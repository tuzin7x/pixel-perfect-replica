import { looksLikeCompetitionStage } from "@/lib/match-heading";
import { pandaTournamentIdentity } from "./tournament-name";

type TournamentRow = { id: string; slug: string; name: string; fetched_at: string | null };
type TournamentPayload = Record<string, unknown>;
const record=(value:unknown):TournamentPayload =>
  value && typeof value==="object" && !Array.isArray(value) ? value as TournamentPayload : {};

function parseId(slug:string):string|null {
  const found=/^pandascore-(\d{1,12})$/.exec(slug);
  return found?.[1]??null;
}

async function requestPanda(path:string,token:string):Promise<unknown> {
  let response:Response;
  try {
    response=await fetch("https://api.pandascore.co"+path,{
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      cache:"no-store",
      signal:AbortSignal.timeout(14000),
    });
  } catch { throw new Error("PandaScore indisponível durante a identificação de campeonatos."); }
  if(response.status===401||response.status===403)
    throw new Error("Acesso à identificação de campeonatos recusado pela PandaScore.");
  if(response.status===429)throw new Error("Cota da PandaScore atingida.");
  if(!response.ok) throw new Error("PandaScore respondeu HTTP "+response.status);
  return response.json();
}

/**
 * Correct existing stage-only records with their real PandaScore tournament IDs.
 * Uses the vendor's bulk GET /tournaments?filter[id]=... route, falling back to
 * a *small* set of individual GET /tournaments/:id requests if filtering isn't
 * supported by this plan. Only writes grounded league/series titles.
 *
 * Safe to call repeatedly from the scheduled importer: the oldest unresolved
 * tournament records are processed first and moved to the back of the queue.
 */
export async function backfillPandascoreTournamentTitles(maxIds=40) {
  const token=process.env["PANDASCORE_API_KEY"];
  if(!token || process.env["PANDASCORE_BETTING_LICENSE_APPROVED"]!=="true")
    return {checked:0,resolved:0,pending:0,skipped:"credentials_or_license" as const};
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {data:rows,error}=await supabaseAdmin.from("tournaments")
    .select("id,slug,name,fetched_at")
    .eq("source_id","pandascore")
    .order("fetched_at",{ascending:true})
    .limit(1000);
  if(error) throw new Error("Não foi possível listar campeonatos para identificação.");
  const unresolved=(rows??[] as TournamentRow[]).filter((t:TournamentRow)=>
    (!t.name || looksLikeCompetitionStage(t.name) || /não informado/i.test(t.name)) &&
      !!parseId(t.slug));
  if(!unresolved.length) return {checked:0,resolved:0,pending:0};

  // Prefer live/upcoming fixtures so their correct title becomes visible first.
  const {data:upcoming, error:fixtureError}=await supabaseAdmin.from("matches")
    .select("tournament_id").in("status",["live","upcoming","postponed"]).limit(1000);
  if(fixtureError)throw new Error("Falha ao priorizar campeonatos das próximas partidas.");
  const active=new Set((upcoming??[]).map((m:{tournament_id:string|null})=>m.tournament_id));
  unresolved.sort((a:TournamentRow,b:TournamentRow)=>{
    const relevantA=active.has(a.id)?1:0, relevantB=active.has(b.id)?1:0;
    if(relevantA!==relevantB)return relevantB-relevantA;
    return (a.fetched_at??"").localeCompare(b.fetched_at??"");
  });
  const selected=unresolved.slice(0,Math.max(1,Math.min(maxIds,50)));
  const ids=selected.map((t:TournamentRow)=>parseId(t.slug)!);
  let payloads:TournamentPayload[]=[];
  try {
    const query=new URLSearchParams();
    query.set("filter[id]",ids.join(","));
    query.set("per_page","100");
    const received=await requestPanda("/tournaments?"+query.toString(),token);
    if(!Array.isArray(received))throw new Error("Resposta de torneios inválida.");
    const requested=new Set(ids);
    payloads=received.filter((v:unknown)=>{
      const item=record(v);
      return requested.has(String(item.id??""));
    }).map(record);
    // Avoid marking 50 as fetched when the provider ignored the filter.
    if(!payloads.length)throw new Error("Filtro de campeonatos indisponível.");
  } catch {
    // API plan might not support the batch filter. Limit the fallback to
    // eight requests per run to preserve quotas and scheduled job time.
    for(const id of ids.slice(0,8)) {
      try {
        payloads.push(record(await requestPanda("/tournaments/"+id,token)));
      } catch { /* Leave unresolved. Never infer the event from the phase. */ }
    }
  }

  const byId=new Map(payloads.map(p=>[String(p.id??""),p]));
  let resolved=0,checked=0;
  const now=new Date().toISOString();
  for(const t of selected) {
    const id=parseId(t.slug)!;
    const payload=byId.get(id);
    if(!payload) {
      // Provider did not return this ID. Rotate it to the back of the queue
      // so another tournament gets an opportunity in the next pass.
      await supabaseAdmin.from("tournaments").update({fetched_at:now})
        .eq("id",t.id).eq("name",t.name);
      continue;
    }
    const identity=pandaTournamentIdentity(payload);
    checked++;
    if(identity.title && !looksLikeCompetitionStage(identity.title)) {
      const {error:saveError}=await supabaseAdmin.from("tournaments").update({
        name:identity.title,fetched_at:now,
      }).eq("id",t.id).eq("name",t.name);
      if(saveError)throw new Error("Falha ao salvar o nome de um campeonato.");
      if(identity.stage){
        const {error:matchError}=await supabaseAdmin.from("matches")
          .update({stage:identity.stage})
          .eq("tournament_id",t.id).is("stage",null);
        if(matchError)throw new Error("Falha ao salvar a fase do campeonato.");
      }
      resolved++;
    } else {
      // Rotate unresolved entries, instead of retrying the same group forever.
      await supabaseAdmin.from("tournaments").update({fetched_at:now})
        .eq("id",t.id).eq("name",t.name);
    }
  }
  return {checked,resolved,pending:Math.max(0,unresolved.length-resolved)};
}
