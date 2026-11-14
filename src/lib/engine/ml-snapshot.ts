/**
 * Identity of an ML forecast computed on the owner's runner (audit A2, 2026-11-13).
 * The runner computes `team1_prob` for the team that was in slot 1 OF ITS DATASET. Between the
 * dataset read and the write the fixture can change (slots swapped by the full sync, opponent
 * replaced, format or kickoff moved). Pasting p1 on the current slots then flips the forecast
 * (P(A)=0.80 became P(B)=0.80 in the reproduction).
 *
 * Rule: the runner sends the identity it computed for; the server
 * - records as is when the identity still matches;
 * - orients ONLY a swap of the same two teams (p -> 1-p), keeping the original snapshot in `inputs`;
 * - rejects anything else (other team, format change, kickoff moved beyond the +-6 h drift, kickoff
 *   already passed, cutoff not before the kickoff) so a new forecast is asked before the start.
 * The DB trigger `guard_shadow_forecast` re-checks slots/format/kickoff against `matches` at INSERT,
 * which closes the window between this read and the write. Pure function, no I/O.
 */
export const ML_SNAPSHOT_DRIFT_MS = 6 * 3600_000;
/** R42: an ML forecast reads only results older than its recording minus 24 h (`EMBARGO` of
 * ml/cs2ml/features.py, pinned by ml-snapshot.test.ts). Re-audit F02 (2026-11-14): the cutoff was only
 * checked against the kickoff, so a runner bug sending cutoff = now would have been recorded. */
export const ML_DATA_EMBARGO_MS = 24 * 3600_000;
/** Clock tolerance of that check: the runner computes the cutoff and the snapshot time together
 * (exactly 24 h apart); the server's own clock gets the runner's skew and upload time on top. */
export const ML_CUTOFF_TOLERANCE_MS = 60_000;
export const ML_CUTOFF_SERVER_SKEW_MS = 10 * 60_000;

export type MlSnapshot = { team1_id: string; team2_id: string; format: string; scheduled_at: string; computed_at?: string | null };
export type CurrentFixture = { team1_id: string | null; team2_id: string | null; format: string | null; scheduled_at: string | null };
export type SnapshotReject = "snapshot_missing" | "teams_changed" | "format_changed" | "kickoff_changed" | "kickoff_passed" | "cutoff_after_kickoff" | "cutoff_inside_embargo" | "computed_in_future";
export type SnapshotDecision = { ok: true; swapped: boolean; team1Prob: number } | { ok: false; reason: SnapshotReject };

const fmt = (f: string | null | undefined) => (f ?? "").toUpperCase();

export function readSnapshot(r: any): MlSnapshot | null {
  const s = r?.snapshot;
  if (!s || typeof s !== "object") return null;
  const ok = typeof s.team1_id === "string" && typeof s.team2_id === "string" && s.team1_id && s.team2_id && s.team1_id !== s.team2_id &&
    /^BO[135]$/i.test(String(s.format ?? "")) && Number.isFinite(Date.parse(String(s.scheduled_at)));
  return ok ? { team1_id: s.team1_id, team2_id: s.team2_id, format: fmt(s.format), scheduled_at: String(s.scheduled_at),
    computed_at: typeof s.computed_at === "string" ? s.computed_at : null } : null;
}

export function mlSnapshotDecision(snap: MlSnapshot | null, m: CurrentFixture, team1Prob: number, dataCutoffAt: string, now: number): SnapshotDecision {
  if (!snap) return { ok: false, reason: "snapshot_missing" };
  if (!m.team1_id || !m.team2_id) return { ok: false, reason: "teams_changed" };
  const same = snap.team1_id === m.team1_id && snap.team2_id === m.team2_id;
  const swapped = snap.team1_id === m.team2_id && snap.team2_id === m.team1_id;
  if (!same && !swapped) return { ok: false, reason: "teams_changed" };
  if (fmt(snap.format) !== fmt(m.format)) return { ok: false, reason: "format_changed" };
  const kick = Date.parse(m.scheduled_at ?? ""), snapKick = Date.parse(snap.scheduled_at);
  // R16: a drifted fixture is accepted only for records made before BOTH the planned (the snapshot's) and
  // the current start. During a reschedule the current start is later; a forecast arriving after the
  // ORIGINAL start (the series may have begun then) was accepted (performance mission, 2026-11-14).
  if (!Number.isFinite(kick) || kick <= now || !Number.isFinite(snapKick) || snapKick <= now) return { ok: false, reason: "kickoff_passed" };
  if (Math.abs(kick - snapKick) > ML_SNAPSHOT_DRIFT_MS) return { ok: false, reason: "kickoff_changed" };
  const cutoff = Date.parse(dataCutoffAt);
  if (!Number.isFinite(cutoff) || cutoff >= Math.min(kick, snapKick)) return { ok: false, reason: "cutoff_after_kickoff" };
  if (snap.computed_at && Date.parse(snap.computed_at) > now + 5 * 60_000) return { ok: false, reason: "computed_in_future" };
  // The data the forecast read must end 24 h before it was computed (and before now): never inside the embargo.
  const computed = snap.computed_at ? Date.parse(snap.computed_at) : NaN;
  if (Number.isFinite(computed) && cutoff > computed - ML_DATA_EMBARGO_MS + ML_CUTOFF_TOLERANCE_MS) return { ok: false, reason: "cutoff_inside_embargo" };
  if (cutoff > now - ML_DATA_EMBARGO_MS + ML_CUTOFF_SERVER_SKEW_MS) return { ok: false, reason: "cutoff_inside_embargo" };
  return { ok: true, swapped, team1Prob: swapped ? 1 - team1Prob : team1Prob };
}
