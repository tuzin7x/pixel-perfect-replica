/** Read-only prospective coverage audit. This never creates model predictions.
 * Counts distinct eligible fixture IDs, not forecast rows, so Elo+V5
 * together count as ONE covered match. All times are server UTC instants. */
import { forecastableStatus } from "./engine/reschedule";
import { kickoffDriftAccepted } from "./engine/forecast-integrity";

export type ShadowCoverageFixture = {
  id: string;
  status: string;
  scheduled_at: string | null;
  /** Last recheck by id: a `postponed` fixture with a confirmed new time is forecastable (audit F07/Z0). */
  fetched_at?: string | null;
  format: string | null;
  team1_id: string | null;
  team2_id: string | null;
};
export type ShadowCoverageRow = {
  match_id: string; model_version: string;
  team1_id: string; team2_id: string; format: string;
  scheduled_at: string; outcome: string;
  /** Record time: a same-day slip within the drift rule keeps the row valid (R16). */
  created_at?: string | null;
};
export type ShadowCoverageSummary = {
  eligible: number;
  paired: number;
  partial: number;
  missing: number;
  missingWithin30Min: number;
  truncated: boolean;
};

/** Unlike accuracy, coverage includes upcoming fixtures regardless of the
 * side chosen or missing probabilities. Existing old model versions cannot
 * count towards today's paired coverage. */
export function summarizeShadowCoverage(
  fixtures: readonly ShadowCoverageFixture[],
  rows: readonly ShadowCoverageRow[],
  now: number,
  championVersion: string,
  challengerVersion: string,
  truncated = false,
): ShadowCoverageSummary {
  const horizon = now + 24 * 3_600_000;
  const eligible = new Map<string, ShadowCoverageFixture>();
  for (const f of fixtures) {
    const at = f.scheduled_at ? Date.parse(f.scheduled_at) : NaN;
    // Same rule as every recorder (`forecastableStatus`): upcoming, or a confirmed reschedule
    // (review of audit Z0: this copy still read only `upcoming`, so the tier-S gap never alarmed).
    if (!forecastableStatus(f, now) || !f.team1_id || !f.team2_id ||
      f.team1_id === f.team2_id || !["BO1", "BO3", "BO5"].includes((f.format ?? "").toUpperCase()) ||
      !Number.isFinite(at) || at <= now + 60_000 || at > horizon) continue;
    eligible.set(f.id, f);
  }
  const registered = new Map<string, Set<string>>();
  for (const r of rows) {
    const fixture = eligible.get(r.match_id);
    if (!fixture || (r.model_version !== championVersion &&
      r.model_version !== challengerVersion)) continue;
    // A voided forecast or one made for another roster or another day is not coverage of the
    // current fixture. Same identity rules as the settlement that will score the row
    // (`pickSettlementDecision`, R16; review 2026-11-14): the same two teams in either slot, and
    // the same kickoff or a slip within the drift rule recorded before both starts. A routine
    // delay after T-24h used to read "sem nenhum registro" and fire the 30-min alarm for good,
    // since the recorder never writes a second row for the same (match_id, model_version).
    const samePair = (r.team1_id === fixture.team1_id && r.team2_id === fixture.team2_id) ||
      (r.team1_id === fixture.team2_id && r.team2_id === fixture.team1_id);
    const sameKickoff = Date.parse(r.scheduled_at) === Date.parse(fixture.scheduled_at!) ||
      kickoffDriftAccepted(r.scheduled_at, fixture.scheduled_at, r.created_at);
    if (r.outcome !== "pending" || !samePair ||
      r.format.toUpperCase() !== (fixture.format ?? "").toUpperCase() || !sameKickoff) continue;
    const set = registered.get(r.match_id) ?? new Set<string>();
    set.add(r.model_version);
    registered.set(r.match_id, set);
  }
  let paired = 0, partial = 0, missing = 0, missingWithin30Min = 0;
  for (const [id, f] of eligible) {
    const got = registered.get(id);
    if (got?.has(championVersion) && got.has(challengerVersion)) {
      paired++;
      continue;
    }
    if (got?.size) partial++;
    else missing++;
    if (Date.parse(f.scheduled_at!) <= now + 30 * 60_000) missingWithin30Min++;
  }
  return { eligible: eligible.size, paired, partial, missing, missingWithin30Min, truncated };
}
