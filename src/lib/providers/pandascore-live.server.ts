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
  const confirmed=await reconcileStoredLive(
    supabaseAdmin,
    new Set(running.map(m=>m.externalId)),
    new Set(past.map(m=>m.externalId)),
    apiKey,fetchedAt,
  );

  // Terminal states win over stale running snapshots.
  const byExternalId = new Map<string, NormalizedMatch>();
  for (const m of [...running, ...past, ...confirmed]) byExternalId.set(m.externalId, m);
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
    id: string; status: string; team1_score: number | null;
    team2_score: number | null;
  }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabaseAdmin.from("matches")
      .select("id,status,team1_score,team2_score")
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
    // Never revive a completed game because of delayed provider snapshots.
    if (["finished","cancelled"].includes(row.status) &&
        (match.status==="live" || match.status==="upcoming")) continue;
    const stateChanged = row.status !== match.status;
    const scoreChanged =
      (match.team1Score != null && row.team1_score !== match.team1Score) ||
      (match.team2Score != null && row.team2_score !== match.team2Score);
    // A running game should have its freshness renewed on every confirmed
    // poll, not just when the series score changes.
    if (stateChanged || scoreChanged || match.status==="live") changes.push({ id, match });
  }

  let updated = 0;
  for (let offset = 0; offset < changes.length; offset += 8) {
    const chunk = changes.slice(offset, offset + 8);
    await Promise.all(chunk.map(async ({ id, match }) => {
      const values: {
        status: NormalizedMatch["status"]; fetched_at: string;
        live_updated_at?: string | null;
        team1_score?: number; team2_score?: number;
      } = { status: match.status, fetched_at: fetchedAt };
      values.live_updated_at = match.status === "live" ? fetchedAt : null;
      if (match.team1Score != null) values.team1_score = match.team1Score;
      if (match.team2Score != null) values.team2_score = match.team2Score;
      const { error } = await supabaseAdmin.from("matches").update(values).eq("id", id);
      if (error) throw new Error("Falha ao atualizar status de uma partida.");
      updated++;
    }));
  }

  return { checked: byExternalId.size, running: running.length, individuallyChecked:confirmed.length, updated, fetchedAt };
}
