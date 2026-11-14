/**
 * Reads of the shadow coverage audit (admin only, service role; R11). Apart from
 * `admin.functions.ts` so the query itself is tested (review 2026-11-14): a copy of the eligibility
 * rule that read only `upcoming` is what hid the tier-S gap (audit Z0).
 */
import { DECISION_STATUSES } from "./engine/forecast-eligibility";
import { summarizeShadowCoverage, type ShadowCoverageFixture, type ShadowCoverageRow, type ShadowCoverageSummary } from "./shadow-coverage";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
export const SHADOW_COVERAGE_PREVIEW = 300;

/** Null when a read fails: the admin then shows "sem leitura", never a coverage figure. */
export async function loadShadowCoverage(db: Db, now: number, champion: string, challenger: string): Promise<ShadowCoverageSummary | null> {
  // Same statuses as every recorder (`forecastableStatus` keeps a postponed fixture only with a
  // confirmed new time, read from `fetched_at`). One extra row signals that the preview is capped:
  // never imply coverage of every fixture when more than the limit are eligible.
  const { data: fixtures, error } = await db.from("matches").select("id,status,scheduled_at,fetched_at,format,team1_id,team2_id")
    .in("status", [...DECISION_STATUSES]).not("team1_id", "is", null).not("team2_id", "is", null)
    .gt("scheduled_at", new Date(now + 60_000).toISOString())
    .lte("scheduled_at", new Date(now + 24 * 3_600_000).toISOString())
    .order("scheduled_at", { ascending: true }).order("id", { ascending: true }).limit(SHADOW_COVERAGE_PREVIEW + 1);
  if (error) return null;
  const window: ShadowCoverageFixture[] = (fixtures ?? []).slice(0, SHADOW_COVERAGE_PREVIEW);
  const rows: ShadowCoverageRow[] = [];
  // Avoid exceeding URL/query parameter limits with a single large IN.
  for (let offset = 0; offset < window.length; offset += 75) {
    const ids = window.slice(offset, offset + 75).map(f => f.id);
    const { data, error: readError } = await db.from("shadow_forecasts")
      .select("match_id,model_version,team1_id,team2_id,format,scheduled_at,created_at,outcome").in("match_id", ids);
    if (readError) return null;
    rows.push(...(data ?? []));
  }
  return summarizeShadowCoverage(window, rows, now, champion, challenger, (fixtures?.length ?? 0) > SHADOW_COVERAGE_PREVIEW);
}
