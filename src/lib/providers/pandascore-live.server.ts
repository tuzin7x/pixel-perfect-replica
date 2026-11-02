import { normalizePandascoreMatches } from "./pandascore";
import type { NormalizedMatch } from "./types";

/** Pequena consulta de status para manter o painel atualizado sem publicar o site. */
async function readStatus(endpoint: "running" | "past", apiKey: string, at: string) {
  const url = new URL("https://api.pandascore.co/csgo/matches/" + endpoint);
  url.searchParams.set("page", "1");
  url.searchParams.set("per_page", "100");
  if (endpoint === "past") url.searchParams.set("sort", "-begin_at");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("PandaScore indisponível ou demorou a responder.");
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("PandaScore recusou o acesso configurado.");
  if (response.status === 429)
    throw new Error("Limite de consultas da PandaScore atingido.");
  if (!response.ok) throw new Error("PandaScore HTTP " + response.status);
  return normalizePandascoreMatches(await response.json(), at);
}

/** Recheck a small batch of persisted live fixtures by *their own* PandaScore
 * match IDs. A match may fall outside the last 100 past results, which would
 * otherwise leave a stale AO VIVO badge permanently.
 */
async function reconcileStoredLive(
  db:any,
  runningIds:Set<string>,
  pastIds:Set<string>,
  apiKey:string,
  at:string,
):Promise<NormalizedMatch[]> {
  const threshold=new Date(Date.now()-10*60_000).toISOString();
  const {data:rows,error}=await db.from("matches")
    .select("id,scheduled_at,fetched_at")
    .eq("source_id","pandascore").eq("status","live")
    .lt("fetched_at",threshold)
    .order("fetched_at",{ascending:true}).limit(8);
  if(error)throw new Error("Falha ao localizar partidas ao vivo desatualizadas.");
  if(!rows?.length)return [];

  const ids=rows.map((r:{id:string})=>r.id);
  const {data:links,error:linkError}=await db.from("external_ids")
    .select("entity_id,external_id")
    .eq("source_id","pandascore").eq("entity_type","match")
    .in("entity_id",ids);
  if(linkError)throw new Error("Falha ao encontrar IDs das partidas antigas.");
  const linked=new Map<string,string>(
    (links??[]).map((x:{entity_id:string;external_id:string})=>[x.entity_id,x.external_id]));
  const stale=rows.filter((row:{id:string})=>{
    const externalId=linked.get(row.id);
    return externalId && !runningIds.has(externalId) && !pastIds.has(externalId);
  });
  const resolved:NormalizedMatch[]=[];
  // Bounded at 8 GET requests per 5-minute cycle, with max four in flight.
  for(let i=0;i<stale.length;i+=4){
    await Promise.all(stale.slice(i,i+4).map(async (row:{id:string})=>{
      const externalId=linked.get(row.id);
      if(!externalId)return;
      let response:Response;
      try {
        response=await fetch("https://api.pandascore.co/csgo/matches/"+encodeURIComponent(externalId),{
          headers:{Authorization:"Bearer "+apiKey,Accept:"application/json"},
          cache:"no-store",signal:AbortSignal.timeout(12000),
        });
      }catch{return;}
      if(response.status===429)return;
      if(!response.ok)return;
      try {
        const [match]=normalizePandascoreMatches([await response.json()],at);
        if(match && match.externalId===externalId && ["live","finished","cancelled","postponed"].includes(match.status))
          resolved.push(match);
      }catch{ /* Never infer a result from invalid provider data. */ }
    }));
  }
  return resolved;
}


/**
 * A postponed match may disappear from /upcoming, while its old scheduled_at
 * is retained by PandaScore. Revisit stored fixture IDs until a new official
 * time is published. Also check a few near-kickoff upcoming games for delays.
 * Bounded to eight detail GETs per 5-minute cron run, spread over old rows.
 */
async function reconcileStoredPending(db:any,apiKey:string,at:string):Promise<NormalizedMatch[]>{
  const now=Date.now();
  const threshold=new Date(now-5*60_000).toISOString();
  const [postponed,nearby]=await Promise.all([
    db.from("matches").select("id")
      .eq("source_id","pandascore").eq("status","postponed")
      .lt("fetched_at",threshold)
      .order("fetched_at",{ascending:true}).limit(4),
    db.from("matches").select("id")
      .eq("source_id","pandascore").eq("status","upcoming")
      .gte("scheduled_at",new Date(now-6*60*60_000).toISOString())
      .lte("scheduled_at",new Date(now+3*60*60_000).toISOString())
      .lt("fetched_at",threshold)
      .order("scheduled_at",{ascending:true}).limit(4),
  ]);
  if(postponed.error||nearby.error)throw new Error("Falha ao conferir partidas adiadas.");
  const ids=[...new Set([...(postponed.data??[]),...(nearby.data??[])].map(
    (row:{id:string})=>row.id))];
  if(!ids.length)return [];
  const {data:linked,error}=await db.from("external_ids")
    .select("external_id,entity_id").eq("source_id","pandascore")
    .eq("entity_type","match").in("entity_id",ids);
  if(error)throw new Error("Falha ao localizar partidas reagendadas.");
  const idMap=new Map<string,string>((linked??[]).map(
    (row:{entity_id:string;external_id:string})=>[row.entity_id,row.external_id]));
  const output:NormalizedMatch[]=[];
  for(let i=0;i<ids.length;i+=4) {
    await Promise.all(ids.slice(i,i+4).map(async(id:string)=>{
      const externalId=idMap.get(id);
      if(!externalId)return;
      try {
        const response=await fetch("https://api.pandascore.co/csgo/matches/"+
          encodeURIComponent(externalId),{
            headers:{Authorization:"Bearer "+apiKey,Accept:"application/json"},
            cache:"no-store",signal:AbortSignal.timeout(12000),
          });
        if(!response.ok)return;
        const [match]=normalizePandascoreMatches([await response.json()],at);
        if(match && match.externalId===externalId)output.push(match);
      }catch{ /* Keep prior confirmed DB status on transient provider failures. */ }
    }));
  }
  return output;
}

/**
 * Verifica jogos em andamento e concluídos recentemente sem reinserir todo
 * o calendário, equipes e torneios. Atualiza SOMENTE partidas existentes.
 * O retorno não contém segredos nem dados não públicos.
 */
export async function refreshPandascoreLiveMatches() {
  const apiKey = process.env.PANDASCORE_API_KEY;
  if (!apiKey) throw new Error("Configure a chave PandaScore nos Secrets.");
  if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
    throw new Error("Verifique a autorização da licença antes de consultar a PandaScore.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const fetchedAt = new Date().toISOString();
  const [running, past] = await Promise.all([
    readStatus("running", apiKey, fetchedAt),
    readStatus("past", apiKey, fetchedAt),
  ]);
  const [confirmed,pending] = await Promise.all([
    reconcileStoredLive(supabaseAdmin,
      new Set(running.map(m=>m.externalId)),
      new Set(past.map(m=>m.externalId)),apiKey,fetchedAt),
    reconcileStoredPending(supabaseAdmin,apiKey,fetchedAt),
  ]);

  // An explicit result or running match takes precedence over a delayed
  // provider fixture. Individual ID checks refresh postponed schedules.
  const byExternalId = new Map<string, NormalizedMatch>();
  for (const m of [...past, ...confirmed, ...pending, ...running]) {
    const old=byExternalId.get(m.externalId);
    if(old && ["finished","cancelled"].includes(old.status) &&
        !["finished","cancelled"].includes(m.status))continue;
    byExternalId.set(m.externalId,m);
  }
  const individuallyChecked=new Set([...confirmed,...pending].map(m=>m.externalId));
  const externalIds = [...byExternalId.keys()];
  const externalToLocal = new Map<string, string>();
  for (let offset = 0; offset < externalIds.length; offset += 100) {
    const chunk = externalIds.slice(offset, offset + 100);
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", "pandascore").eq("entity_type", "match")
      .in("external_id", chunk);
    if (error) throw new Error("Falha ao localizar partidas existentes.");
    for (const row of data ?? []) externalToLocal.set(row.external_id, row.entity_id);
  }

  const ids = [...new Set(externalToLocal.values())];
  const current = new Map<string, {
    id: string; status: string; scheduled_at: string | null;
    team1_score: number | null; team2_score: number | null;
  }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabaseAdmin.from("matches")
      .select("id,status,scheduled_at,team1_score,team2_score")
      .in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("Falha ao consultar status armazenados.");
    for (const row of data ?? []) current.set(row.id, row);
  }

  const changes: Array<{ id: string; match: NormalizedMatch }> = [];
  for (const [externalId, match] of byExternalId) {
    const id = externalToLocal.get(externalId);
    if (!id) continue;
    const row = current.get(id);
    if (!row) continue;
    // Never revive a completed game from a late provider snapshot.
    if (["finished","cancelled"].includes(row.status) &&
        !["finished","cancelled"].includes(match.status)) continue;
    // A postponed game cannot silently become upcoming at its OLD time.
    // PandaScore's new schedule has rescheduled=true and normalizes to postponed.
    if(row.status==="postponed" && match.status==="upcoming")continue;
    const stateChanged = row.status !== match.status;
    const scheduleChanged = row.scheduled_at !== match.scheduledAt;
    const scoreChanged = row.team1_score !== match.team1Score ||
      row.team2_score !== match.team2Score;
    // Refresh freshness on each individual detail check, even if its
    // postponement still has no confirmed new time.
    if (stateChanged || scheduleChanged || scoreChanged || match.status==="live" ||
        individuallyChecked.has(externalId)) changes.push({ id, match });
  }

  // Trigger a forecast refresh only after a stored game becomes
  // officially finished, not after every running poll or 0:0 update.
  const newlyFinished=changes.filter(({id,match})=>
    match.status==="finished" && current.get(id)?.status!=="finished" &&
    match.team1Score!==null && match.team2Score!==null &&
    match.team1Score!==match.team2Score).length;
  let updated = 0;
  for (let offset = 0; offset < changes.length; offset += 8) {
    const chunk = changes.slice(offset, offset + 8);
    await Promise.all(chunk.map(async ({ id, match }) => {
      const values: {
        status: NormalizedMatch["status"]; fetched_at: string;
        live_updated_at: string | null;
        scheduled_at: string | null;
        team1_score: number | null; team2_score: number | null;
      } = {
        status: match.status,fetched_at: fetchedAt,
        scheduled_at:match.scheduledAt,
        live_updated_at:match.status==="live"?fetchedAt:null,
        team1_score:match.team1Score,team2_score:match.team2Score,
      };
      const { error } = await supabaseAdmin.from("matches").update(values).eq("id", id);
      if (error) throw new Error("Falha ao atualizar status de uma partida.");
      updated++;
    }));
  }

  return { checked: byExternalId.size, running: running.length,
    individuallyChecked:confirmed.length,scheduleRechecked:pending.length,
    newlyFinished,updated,fetchedAt };
}
