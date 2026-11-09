/**
 * Roster snapshots for the teams that play next. The pre-game evidence rubric
 * accepts a PandaScore five-player roster observed before the forecast as an
 * independent corroboration channel; without it, tier C/D games (no Valve
 * rank) can never leave "baixa evidência". This job refreshes, in kickoff
 * order, the teams with a game in the next 48h (upcoming or a PandaScore-
 * confirmed reschedule) whose latest snapshot is stale: older than 24h for a
 * game in the next 24h, else older than 5 days (`kickoffRosterSkip`). A team
 * whose last attempt gave no valid roster waits 12h (logged `emptyTeamIds`).
 * Bounded per run (PandaScore quota + worker budget).
 */
import { pregameMarketFixture } from "../schedule-board";
import { ROSTER_EMPTY_RETRY_MS, ROSTER_FRESH_MS, chooseKickoffTeams, emptyRosterAttempt, kickoffRosterSkip } from "./ingestion-priority";
import { ingestPandaTeamRoster } from "./pandascore-rosters.server";

type Db = any;
export const KICKOFF_HORIZON_MS = 48 * 3600_000;
export { ROSTER_FRESH_MS };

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
  const pick = chooseKickoffTeams(games, skip, new Set(linked.keys()), opts.maxTeams ?? 8);
  const pending = chooseKickoffTeams(games, skip, new Set(linked.keys()), 10_000).length;
  const timestamp = new Date(now).toISOString();
  let attempted = 0, snapshots = 0, failures = 0, blocked = false;
  const reasons: Record<string, number> = {};
  const emptyTeamIds: string[] = [];
  for (const team of pick) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    attempted++;
    const r = await ingestPandaTeamRoster(db, token, { entity_id: team, external_id: linked.get(team)! }, names.get(team) ?? "", timestamp);
    if (r.snapshot) snapshots++;
    if (r.failure) { failures++; reasons[r.failure] = (reasons[r.failure] ?? 0) + 1; }
    if (emptyRosterAttempt(r)) emptyTeamIds.push(team);
    if (r.blocked) { blocked = true; break; }
  }
  const cooling = ids.filter((t) => skip.has(t) && lastEmptyAt.has(t) && now - lastEmptyAt.get(t)! < ROSTER_EMPTY_RETRY_MS).length;
  await db.from("data_sync_logs").insert({
    source_id: "pandascore", job_type: "roster_kickoff", started_at: timestamp, finished_at: new Date().toISOString(),
    status: failures ? "partial" : "success", items_fetched: attempted, items_upserted: snapshots,
    error_message: failures ? "Alguns elencos não puderam ser verificados." : null,
    details: { teamsNext48h: ids.length, skippedTeams: skip.size, coolingTeams: cooling, pendingBefore: pending, attempted, snapshots,
      failures: reasons, quotaBlocked: blocked, emptyTeamIds },
  });
  return { attempted, snapshots, pending: Math.max(0, pending - snapshots), reason: null as string | null };
}
