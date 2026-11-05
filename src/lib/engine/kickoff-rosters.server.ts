/**
 * Roster snapshots for the teams that play next. The pre-game evidence rubric
 * accepts a PandaScore five-player roster observed before the forecast as an
 * independent corroboration channel; without it, tier C/D games (no Valve
 * rank) can never leave "baixa evidência". This job refreshes, in kickoff
 * order, the teams with a game in the next 48h whose latest snapshot is older
 * than ROSTER_FRESH_MS. Bounded per run (PandaScore quota + worker budget).
 */
import { chooseKickoffTeams } from "./ingestion-priority";
import { ingestPandaTeamRoster } from "./pandascore-rosters.server";

type Db = any;
export const KICKOFF_HORIZON_MS = 48 * 3600_000;
export const ROSTER_FRESH_MS = 5 * 86400_000;

export async function refreshKickoffRosters(db: Db, opts: { maxTeams?: number; now?: number; deadline?: number | undefined } = {}) {
  const token = process.env.PANDASCORE_API_KEY;
  if (!token || process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true")
    return { attempted: 0, snapshots: 0, pending: 0, reason: "PandaScore não autorizado para coleta de elencos." };
  const now = opts.now ?? Date.now();
  const { data: games, error } = await db.from("matches").select("team1_id,team2_id,scheduled_at")
    .eq("status", "upcoming").gt("scheduled_at", new Date(now).toISOString())
    .lte("scheduled_at", new Date(now + KICKOFF_HORIZON_MS).toISOString())
    .order("scheduled_at", { ascending: true }).limit(400);
  if (error) throw new Error("Falha ao listar partidas para atualizar elencos.");
  const ids = [...new Set((games ?? []).flatMap((m: any) => [m.team1_id, m.team2_id]).filter(Boolean))] as string[];
  if (!ids.length) return { attempted: 0, snapshots: 0, pending: 0, reason: "Sem partidas nas próximas 48h." };
  const fresh = new Set<string>(), linked = new Map<string, string>(), names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const [obs, links, teams] = await Promise.all([
      db.from("pandascore_roster_observations").select("team_id").in("team_id", chunk)
        .gte("observed_at", new Date(now - ROSTER_FRESH_MS).toISOString()),
      db.from("external_ids").select("entity_id,external_id").eq("source_id", "pandascore").eq("entity_type", "team").in("entity_id", chunk),
      db.from("teams").select("id,name").in("id", chunk),
    ]);
    if (obs.error || links.error || teams.error) throw new Error("Falha ao conferir elencos e vínculos PandaScore.");
    for (const o of obs.data ?? []) fresh.add(o.team_id);
    // Ambiguous links (one team, several PandaScore IDs) are skipped, never guessed.
    const per = new Map<string, Set<string>>();
    for (const l of links.data ?? []) { const s = per.get(l.entity_id) ?? new Set<string>(); s.add(l.external_id); per.set(l.entity_id, s); }
    for (const [team, ext] of per) if (ext.size === 1) linked.set(team, [...ext][0]!);
    for (const t of teams.data ?? []) names.set(t.id, t.name);
  }
  const pick = chooseKickoffTeams(games ?? [], fresh, new Set(linked.keys()), opts.maxTeams ?? 8);
  const pending = chooseKickoffTeams(games ?? [], fresh, new Set(linked.keys()), 10_000).length;
  const timestamp = new Date(now).toISOString();
  let attempted = 0, snapshots = 0, failures = 0, blocked = false;
  const reasons: Record<string, number> = {};
  for (const team of pick) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    attempted++;
    const r = await ingestPandaTeamRoster(db, token, { entity_id: team, external_id: linked.get(team)! }, names.get(team) ?? "", timestamp);
    if (r.snapshot) snapshots++;
    if (r.failure) { failures++; reasons[r.failure] = (reasons[r.failure] ?? 0) + 1; }
    if (r.blocked) { blocked = true; break; }
  }
  await db.from("data_sync_logs").insert({
    source_id: "pandascore", job_type: "roster_kickoff", started_at: timestamp, finished_at: new Date().toISOString(),
    status: failures ? "partial" : "success", items_fetched: attempted, items_upserted: snapshots,
    error_message: failures ? "Alguns elencos não puderam ser verificados." : null,
    details: { teamsNext48h: ids.length, freshTeams: fresh.size, pendingBefore: pending, attempted, snapshots, failures: reasons, quotaBlocked: blocked },
  });
  return { attempted, snapshots, pending: Math.max(0, pending - snapshots), reason: null as string | null };
}
