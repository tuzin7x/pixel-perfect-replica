import { normalizePandascoreMatches } from "./pandascore";
import type { NormalizedMatch } from "./types";
import { liveRowDiff } from "./live-diff";
import { alignLiveScore, type LiveAlignReject } from "./live-align";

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

/**
 * Look up stored fixtures by their own PandaScore IDs through the list
 * endpoint (`/csgo/matches?filter[id]=...`). The single-match endpoint
 * `/csgo/matches/{id}` returns 403 on the current plan, which previously left
 * finished games stuck as AO VIVO. One request covers up to 100 IDs.
 * Transient failures return [] so prior confirmed DB state is kept.
 */
async function readByIds(externalIds:string[],apiKey:string,at:string):Promise<NormalizedMatch[]>{
  const ids=[...new Set(externalIds.filter(id=>/^\d+$/.test(id)))].slice(0,100);
  if(!ids.length)return [];
  const url=new URL("https://api.pandascore.co/csgo/matches");
  url.searchParams.set("filter[id]",ids.join(","));
  url.searchParams.set("per_page","100");
  let response:Response;
  try {
    response=await fetch(url,{
      headers:{Authorization:"Bearer "+apiKey,Accept:"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(15000),
    });
  }catch{return [];}
  if(!response.ok){
    console.warn("PandaScore filter[id] lookup failed with HTTP "+response.status);
    return [];
  }
  try {
    const wanted=new Set(ids);
    return normalizePandascoreMatches(await response.json(),at)
      .filter(m=>wanted.has(m.externalId));
  }catch{ return []; /* Never infer a result from invalid provider data. */ }
}

async function externalIdsFor(db:any,ids:string[]):Promise<Map<string,string>>{
  if(!ids.length)return new Map();
  const {data,error}=await db.from("external_ids")
    .select("entity_id,external_id")
    .eq("source_id","pandascore").eq("entity_type","match")
    .in("entity_id",ids);
  if(error)throw new Error("Falha ao encontrar IDs das partidas armazenadas.");
  return new Map<string,string>(
    (data??[]).map((x:{entity_id:string;external_id:string})=>[x.entity_id,x.external_id]));
}

/** Recheck persisted live fixtures that are absent from /running and the last
 * 100 /past results, so a stale AO VIVO badge cannot persist. */
async function reconcileStoredLive(
  db:any,
  runningIds:Set<string>,
  pastIds:Set<string>,
  apiKey:string,
  at:string,
):Promise<{ matches: NormalizedMatch[]; unresolved: Array<{ externalId: string; got: string }> }> {
  const threshold=new Date(Date.now()-10*60_000).toISOString();
  const {data:rows,error}=await db.from("matches")
    .select("id")
    .eq("source_id","pandascore").eq("status","live")
    .lt("fetched_at",threshold)
    .order("fetched_at",{ascending:true}).limit(50);
  if(error)throw new Error("Falha ao localizar partidas ao vivo desatualizadas.");
  if(!rows?.length)return { matches: [], unresolved: [] };
  const linked=await externalIdsFor(db,rows.map((r:{id:string})=>r.id));
  const stale=[...linked.values()].filter(ext=>!runningIds.has(ext)&&!pastIds.has(ext));
  const read=await readByIds(stale,apiKey,at);
  const usable=read.filter(m=>["live","finished","cancelled","postponed"].includes(m.status));
  // A stuck AO VIVO the provider no longer resolves (absent, or back to "upcoming") is reported in the sync log
  // (R49), never silently kept: MASONIC x EAC stayed "live" 3 days this way (2026-11-21..24).
  const got=new Map(read.map(m=>[m.externalId,m.status]));
  const unresolved=stale.filter(ext=>!usable.some(m=>m.externalId===ext)).map(ext=>({ externalId: ext, got: got.get(ext) ?? "ausente" }));
  return { matches: usable, unresolved };
}


/**
 * A postponed match may disappear from /upcoming, while its old scheduled_at
 * is retained by PandaScore. Revisit stored fixture IDs until a new official
 * time is published. Also check near-kickoff upcoming games for delays.
 * One batched list request per 5-minute run.
 */
async function reconcileStoredPending(db:any,apiKey:string,at:string):Promise<NormalizedMatch[]>{
  const now=Date.now();
  const threshold=new Date(now-5*60_000).toISOString();
  const [postponed,nearby]=await Promise.all([
    db.from("matches").select("id")
      .eq("source_id","pandascore").eq("status","postponed")
      .lt("fetched_at",threshold)
      .order("fetched_at",{ascending:true}).limit(20),
    db.from("matches").select("id")
      .eq("source_id","pandascore").eq("status","upcoming")
      .gte("scheduled_at",new Date(now-6*60*60_000).toISOString())
      .lte("scheduled_at",new Date(now+3*60*60_000).toISOString())
      .lt("fetched_at",threshold)
      .order("scheduled_at",{ascending:true}).limit(20),
  ]);
  if(postponed.error||nearby.error)throw new Error("Falha ao conferir partidas adiadas.");
  const ids=[...new Set([...(postponed.data??[]),...(nearby.data??[])].map(
    (row:{id:string})=>row.id))];
  if(!ids.length)return [];
  const linked=await externalIdsFor(db,ids);
  return readByIds([...linked.values()],apiKey,at);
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
  const [stored,pending] = await Promise.all([
    reconcileStoredLive(supabaseAdmin,
      new Set(running.map(m=>m.externalId)),
      new Set(past.map(m=>m.externalId)),apiKey,fetchedAt),
    reconcileStoredPending(supabaseAdmin,apiKey,fetchedAt),
  ]);
  const confirmed=stored.matches;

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
    team1_id: string | null; team2_id: string | null; format: string | null;
  }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabaseAdmin.from("matches")
      .select("id,status,scheduled_at,team1_score,team2_score,team1_id,team2_id,format")
      .in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("Falha ao consultar status armazenados.");
    for (const row of data ?? []) current.set(row.id, row as any);
  }
  // PandaScore ids of the stored teams: the score is attached by team id, not by position (audit A1).
  const teamIds = [...new Set([...current.values()].flatMap(r => [r.team1_id, r.team2_id]).filter((x): x is string => !!x))];
  const teamExternal = new Map<string, string[]>();
  for (let offset = 0; offset < teamIds.length; offset += 100) {
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", "pandascore").eq("entity_type", "team")
      .in("entity_id", teamIds.slice(offset, offset + 100));
    if (error) throw new Error("Falha ao localizar equipes das partidas.");
    for (const row of data ?? []) teamExternal.set(row.entity_id, [...(teamExternal.get(row.entity_id) ?? []), row.external_id]);
  }
  const rejected: Array<{ id: string; externalId: string; reason: LiveAlignReject | "concurrent_change" }> = [];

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
    const aligned = alignLiveScore({
      team1: row.team1_id ? teamExternal.get(row.team1_id) ?? null : null,
      team2: row.team2_id ? teamExternal.get(row.team2_id) ?? null : null,
      format: row.format,
    }, match);
    if (!aligned.ok) { rejected.push({ id, externalId, reason: aligned.reason }); continue; }
    const slotted: NormalizedMatch = { ...match, team1Score: aligned.team1Score, team2Score: aligned.team2Score };
    const {stateChanged,scheduleChanged,scoreChanged}=liveRowDiff(row,slotted);
    // Refresh freshness on each individual detail check, even if its
    // postponement still has no confirmed new time.
    if (stateChanged || scheduleChanged || scoreChanged || slotted.status==="live" ||
        individuallyChecked.has(externalId)) changes.push({ id, match: slotted });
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
      // Guarded write: the row must still have the identity and format the score was aligned to
      // (a concurrent full sync may have replaced a team or the format meanwhile).
      const row = current.get(id)!;
      let q = supabaseAdmin.from("matches").update(values).eq("id", id);
      q = row.team1_id === null ? q.is("team1_id", null) : q.eq("team1_id", row.team1_id);
      q = row.team2_id === null ? q.is("team2_id", null) : q.eq("team2_id", row.team2_id);
      q = row.format === null ? q.is("format", null) : q.eq("format", row.format as any);
      const { data, error } = await q.select("id");
      if (error) throw new Error("Falha ao atualizar status de uma partida.");
      if (!data?.length) { rejected.push({ id, externalId: match.externalId, reason: "concurrent_change" }); return; }
      updated++;
    }));
  }

  // Append-only kickoff history (migration 0071; provenance columns 0150); never fails the live refresh.
  const {scheduleChangeRows}=await import("@/lib/engine/schedule-changes");
  const {recordScheduleChanges}=await import("@/lib/schedule-changes.server");
  const scheduleChanges=await recordScheduleChanges(supabaseAdmin,scheduleChangeRows(current,
    changes.map(({id,match})=>({id,status:match.status,scheduled_at:match.scheduledAt,
      source_url:match.sourceUrl,fetched_at:fetchedAt}))));

  // Integrity rejections stay visible in the sync log (audit A1); nothing is written for them.
  const rejectedByReason: Record<string, number> = {};
  for (const r of rejected) rejectedByReason[r.reason] = (rejectedByReason[r.reason] ?? 0) + 1;
  if (rejected.length) console.warn("live refresh rejected", rejectedByReason);
  return { checked: byExternalId.size, running: running.length,
    individuallyChecked:confirmed.length,scheduleRechecked:pending.length,
    newlyFinished,updated,fetchedAt,scheduleChanges,
    integrityRejected: rejected.length, rejectedByReason, rejectedSample: rejected.slice(0, 10),
    liveUnresolved: stored.unresolved.slice(0, 20) };
}
