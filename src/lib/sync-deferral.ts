/**
 * Which deferred steps of a scheduled sync are problems (operations review, 2026-11-14). The final
 * reconciler (settlement + pick recording, `settleOfficialRecords`) runs at the end of EVERY sync mode;
 * when a heavy mode (rosters, full, history) runs out of time it is handed to the next live run, which
 * runs every 3 minutes with the same reconciler. Production, 3 days to 2026-11-14 ~11h UTC: 45 rosters
 * runs ended "partial" only for that hand-off, and each was picked up by a live run within <= 300 s
 * (p95 121 s); none was lost. That expected hand-off is kept in the log details (`handedOffToLive`), not
 * reported as a failure. The live mode itself still reports a deferral (it is the reconciler of last
 * resort), and every other deferred step stays an issue. Pure; picks and their rules are untouched.
 */
export const RECONCILER_STAGE = "liquidação final e registro de palpites";

export function deferralIssues(mode: string, deferred: readonly string[]): { issues: string[]; handedOffToLive: boolean } {
  const handedOffToLive = mode !== "live" && deferred.includes(RECONCILER_STAGE);
  return {
    issues: deferred.filter((stage) => !(handedOffToLive && stage === RECONCILER_STAGE)).map((stage) => "Adiado por limite de tempo: " + stage),
    handedOffToLive,
  };
}
