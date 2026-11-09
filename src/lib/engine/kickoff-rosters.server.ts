/**
 * Roster snapshots for the teams that play next. The pre-game evidence rubric
 * accepts a PandaScore five-player roster observed before the forecast as an
 * independent corroboration channel; without it, tier C/D games (no Valve
 * rank) can never leave "baixa evidência". This job refreshes, in kickoff
 * order, the teams with a game in the next 48h (upcoming or a PandaScore-
 * confirmed reschedule) whose latest snapshot is stale: older than 24h for a
 * game in the next 24h, else older than 5 days (`kickoffRosterSkip`). A team
 * whose last attempt gave no valid roster waits 12h (logged `emptyTeamIds`).
 * Teams with a game in the next 24h and NO observation at all go before
 * renewals (`kickoffNeverObserved`). Up to 40 teams per run, fetched with the
 * PandaScore list endpoint (50 ids per request; 401/403/429 stops the run),
 * ingested 4 at a time, bounded by the worker deadline.
 */
import { pregameMarketFixture } from "../schedule-board";
import { KICKOFF_MAX_TEAMS, ROSTER_EMPTY_RETRY_MS, ROSTER_FRESH_MS, chooseKickoffTeams, emptyRosterAttempt, kickoffNeverObserved,
  kickoffRosterSkip } from "./ingestion-priority";
import { ingestPandaTeamPayload, type TeamRosterResult } from "./pandascore-rosters.server";

type Db = any;
export const KICKOFF_HORIZON_MS = 48 * 3600_000;
export { ROSTER_FRESH_MS };

/** PandaScore list endpoint: up to 50 team ids per request (/csgo/teams?filter[id]=). */
export const KICKOFF_LIST_BATCH = 50;
const KICKOFF_INGEST_PARALLEL = 4;

/** One list request; 401/403/429 = blocked (never retried in the same run). */
async function fetchPandaTeams(token: string, externalIds: string[]):
  Promise<{ byId: Map<string, unknown>; failure: string | null; blocked: boolean }> {
  const ids = externalIds.filter((x) => /^\d{1,18}$/.test(x));
  const byId = new Map<string, unknown>();
  if (!ids.length) return { byId, failure: null, blocked: false };
  try {
    const r = await fetch("https://api.pandascore.co/csgo/teams?per_page=50&filter[id]=" + ids.join(","), {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (r.status === 401 || r.status === 403 || r.status === 429) return { byId, failure: "pandascore_http_" + r.status, blocked: true };
    if (!r.ok) return { byId, failure: "pandascore_http_" + r.status, blocked: false };
    const list = await r.json();
    for (const x of Array.isArray(list) ? list : []) if (x && typeof x === "object" && "id" in x) byId.set(String((x as any).id), x);
    return { byId, failure: null, blocked: false };
  } catch (e) {
    return { byId, failure: e instanceof Error && /timeout|abort/i.test(e.name + " " + e.message) ? "provider_timeout" : "provider_or_parser_error", blocked: false };
  }
}

export async function refreshKickoffRosters(db: Db, opts: { maxTeams?: number; now?: number; deadline?: number | undefined } = {}) {
  const token = process.env.PANDASCORE_API_KEY;
  if (!token || process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true")
    return { attempted: 0, snapshots: 0, pending: 0, reason: "PandaScore não autorizado para coleta de elencos." };
  const now = opts.now ?? Date.now();
  const { data: rows, error } = await db.from("matches").select("team1_id,team2_id,scheduled_at,status,fetched_at,live_updated_at")
    .in("status", ["upcoming", "postponed"]).gt("scheduled_at", new Date(now).toISOString())
    .lte("scheduled_at", new Date(now + KICKOFF_HORIZON_MS).toISOString())
    .order("scheduled_at", { ascending: true }).limit(400);
  if (error) throw new Error("Falha ao listar partidas para atualizar elencos.");
  const games = (rows ?? []).filter((m: any) => pregameMarketFixture(m, now));
  const ids = [...new Set(games.flatMap((m: any) => [m.team1_id, m.team2_id]).filter(Boolean))] as string[];
  if (!ids.length) return { attempted: 0, snapshots: 0, pending: 0, reason: "Sem partidas nas próximas 48h." };
  const nextKickoff = new Map<string, number>();
  for (const m of games) for (const t of [m.team1_id, m.team2_id]) {
    const k = Date.parse(m.scheduled_at);
    if (t && Number.isFinite(k) && k < (nextKickoff.get(t) ?? Infinity)) nextKickoff.set(t, k);
  }
  const lastSnapshotAt = new Map<string, number>(), lastEmptyAt = new Map<string, number>();
  const linked = new Map<string, string>(), names = new Map<string, string>();
  // 50 teams per query keeps the 5-day observation rows under the 1000-row page.
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const [obs, links, teams] = await Promise.all([
      db.from("pandascore_roster_observations").select("team_id,observed_at").in("team_id", chunk)
        .gte("observed_at", new Date(now - ROSTER_FRESH_MS).toISOString()),
      db.from("external_ids").select("entity_id,external_id").eq("source_id", "pandascore").eq("entity_type", "team").in("entity_id", chunk),
      db.from("teams").select("id,name").in("id", chunk),
    ]);
    if (obs.error || links.error || teams.error) throw new Error("Falha ao conferir elencos e vínculos PandaScore.");
    for (const o of obs.data ?? []) {
      const at = Date.parse(o.observed_at);
      if (Number.isFinite(at) && at > (lastSnapshotAt.get(o.team_id) ?? -Infinity)) lastSnapshotAt.set(o.team_id, at);
    }
    // Ambiguous links (one team, several PandaScore IDs) are skipped, never guessed.
    const per = new Map<string, Set<string>>();
    for (const l of links.data ?? []) { const s = per.get(l.entity_id) ?? new Set<string>(); s.add(l.external_id); per.set(l.entity_id, s); }
    for (const [team, ext] of per) if (ext.size === 1) linked.set(team, [...ext][0]!);
    for (const t of teams.data ?? []) names.set(t.id, t.name);
  }
  // Teams whose recent attempt returned no valid roster (logged by this job) wait 12h.
  const { data: recent, error: rErr } = await db.from("data_sync_logs").select("started_at,details")
    .eq("source_id", "pandascore").eq("job_type", "roster_kickoff")
    .gte("started_at", new Date(now - ROSTER_EMPTY_RETRY_MS).toISOString()).limit(200);
  if (rErr) throw new Error("Falha ao ler tentativas recentes de elenco.");
  for (const r of recent ?? []) {
    const at = Date.parse(r.started_at), empty = (r.details as any)?.emptyTeamIds;
    if (!Number.isFinite(at) || !Array.isArray(empty)) continue;
    for (const t of empty) if (typeof t === "string" && at > (lastEmptyAt.get(t) ?? -Infinity)) lastEmptyAt.set(t, at);
  }
  const skip = kickoffRosterSkip({ nextKickoff, lastSnapshotAt, lastEmptyAt, now });
  // Teams playing in the next 24h without ANY stored observation come first.
  const soonUnseen = [...nextKickoff].filter(([t, k]) => k - now <= 24 * 3600_000 && !lastSnapshotAt.has(t) && linked.has(t)).map(([t]) => t);
  const everObserved = new Set<string>();
  for (let i = 0; i < soonUnseen.length; i += 20) {
    const chunk = soonUnseen.slice(i, i + 20);
    const { data, error: e } = await db.from("pandascore_roster_observations").select("team_id").in("team_id", chunk).limit(1000);
    // Unknown (error or truncated page) = treated as observed: only the order changes.
    if (e || (data ?? []).length >= 1000) { for (const t of chunk) everObserved.add(t); continue; }
    for (const o of data ?? []) everObserved.add(o.team_id);
  }
  const first = kickoffNeverObserved({ nextKickoff, lastSnapshotAt, everObserved, now });
  const pick = chooseKickoffTeams(games, skip, new Set(linked.keys()), opts.maxTeams ?? KICKOFF_MAX_TEAMS, first);
  const pending = chooseKickoffTeams(games, skip, new Set(linked.keys()), 10_000).length;
  const timestamp = new Date(now).toISOString();
  let attempted = 0, snapshots = 0, failures = 0, blocked = false, requests = 0;
  const reasons: Record<string, number> = {};
  const emptyTeamIds: string[] = [];
  const late = () => !!opts.deadline && Date.now() > opts.deadline;
  const count = (team: string, r: TeamRosterResult) => {
    attempted++;
    if (r.snapshot) snapshots++;
    if (r.failure) { failures++; reasons[r.failure] = (reasons[r.failure] ?? 0) + 1; }
    if (emptyRosterAttempt(r)) emptyTeamIds.push(team);
  };
  for (let i = 0; i < pick.length && !blocked && !late(); i += KICKOFF_LIST_BATCH) {
    const batch = pick.slice(i, i + KICKOFF_LIST_BATCH);
    requests++;
    const listed = await fetchPandaTeams(token, batch.map((t) => linked.get(t)!));
    if (listed.failure) {
      for (const team of batch) count(team, { hadPlayers: false, playersAdded: 0, rosterObservations: 0, snapshot: false,
        failure: listed.failure, note: null, blocked: listed.blocked });
      if (listed.blocked) blocked = true;
      continue;
    }
    // A team absent from the list answer counts as an empty roster (12h cool-down), like the active import.
    for (let j = 0; j < batch.length && !late(); j += KICKOFF_INGEST_PARALLEL) {
      const part = batch.slice(j, j + KICKOFF_INGEST_PARALLEL);
      const out = await Promise.all(part.map((team) => ingestPandaTeamPayload(db, listed.byId.get(linked.get(team)!) ?? null,
        { entity_id: team, external_id: linked.get(team)! }, names.get(team) ?? "", timestamp)));
      part.forEach((team, k) => count(team, out[k]!));
    }
  }
  const cooling = ids.filter((t) => skip.has(t) && lastEmptyAt.has(t) && now - lastEmptyAt.get(t)! < ROSTER_EMPTY_RETRY_MS).length;
  await db.from("data_sync_logs").insert({
    source_id: "pandascore", job_type: "roster_kickoff", started_at: timestamp, finished_at: new Date().toISOString(),
    status: failures ? "partial" : "success", items_fetched: attempted, items_upserted: snapshots,
    error_message: failures ? "Alguns elencos não puderam ser verificados." : null,
    details: { teamsNext48h: ids.length, skippedTeams: skip.size, coolingTeams: cooling, pendingBefore: pending, attempted, snapshots,
      neverObservedFirst: pick.filter((t) => first.has(t)).length, pandascoreRequests: requests,
      failures: reasons, quotaBlocked: blocked, emptyTeamIds },
  });
  return { attempted, snapshots, pending: Math.max(0, pending - snapshots), reason: null as string | null };
}
