/**
 * Sample gate for the fallback pick tiers (ML and ensemble), owner-approved
 * 2026-11-09 after the agents' review: ML picks with a team below 5 series in
 * history went 4W-6L, with enough sample 8W-1L. The same thresholds as the
 * moderate pick (MODERATE_MIN_SERIES / MODERATE_MIN_RECENT) apply: each team
 * needs >= 5 series as of kickoff and >= 2 in the last 90 days, else no pick.
 */
import { MODERATE_MIN_RECENT, MODERATE_MIN_SERIES } from "./transparent-assessment";

type FormLite = { played: number; last90Days: { played: number } } | null | undefined;

export function fallbackPickSampleOk(f1: FormLite, f2: FormLite): boolean {
  if (!f1 || !f2) return false;
  return Math.min(f1.played, f2.played) >= MODERATE_MIN_SERIES &&
    Math.min(f1.last90Days.played, f2.last90Days.played) >= MODERATE_MIN_RECENT;
}
