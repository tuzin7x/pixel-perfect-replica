import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ML_DATA_EMBARGO_MS, mlSnapshotDecision, readSnapshot } from "./ml-snapshot";

const now = Date.parse("2026-11-13T12:00:00Z");
const kick = "2026-11-13T18:00:00Z";
const snap = { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: kick, computed_at: "2026-11-13T11:55:00Z" };
const cut = "2026-11-12T11:55:00Z";

describe("ML snapshot identity (audit A2)", () => {
  it("records as is when the identity still matches", () => {
    expect(mlSnapshotDecision(snap, { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: kick }, 0.8, cut, now))
      .toEqual({ ok: true, swapped: false, team1Prob: 0.8 });
  });
  it("orients a swap of the same two teams: P(A)=0.80 stays P(A)=0.80 (was P(B)=0.80)", () => {
    const d = mlSnapshotDecision(snap, { team1_id: "B", team2_id: "A", format: "BO3", scheduled_at: kick }, 0.8, cut, now);
    expect(d).toMatchObject({ ok: true, swapped: true });
    expect(d.ok && d.team1Prob).toBeCloseTo(0.2, 12); // new team1 is B
  });
  it("rejects a replaced opponent, a format change, a moved or passed kickoff and a late cutoff", () => {
    const cur = { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: kick };
    expect(mlSnapshotDecision(snap, { ...cur, team2_id: "C" }, 0.8, cut, now)).toEqual({ ok: false, reason: "teams_changed" });
    expect(mlSnapshotDecision(snap, { ...cur, format: "BO1" }, 0.8, cut, now)).toEqual({ ok: false, reason: "format_changed" });
    expect(mlSnapshotDecision(snap, { ...cur, scheduled_at: "2026-11-14T02:00:00Z" }, 0.8, cut, now)).toEqual({ ok: false, reason: "kickoff_changed" });
    expect(mlSnapshotDecision(snap, { ...cur, scheduled_at: "2026-11-13T11:00:00Z" }, 0.8, cut, now)).toEqual({ ok: false, reason: "kickoff_passed" });
    expect(mlSnapshotDecision(snap, cur, 0.8, "2026-11-13T19:00:00Z", now)).toEqual({ ok: false, reason: "cutoff_after_kickoff" });
  });
  // Re-audit F02 (2026-11-14): the cutoff was only checked against the kickoff.
  it("rejects a data cutoff inside the 24 h embargo (R42), relative to the computation and to now", () => {
    const cur = { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: kick };
    expect(mlSnapshotDecision(snap, cur, 0.8, "2026-11-12T12:55:00Z", now)).toEqual({ ok: false, reason: "cutoff_inside_embargo" }); // 23 h before
    expect(mlSnapshotDecision({ ...snap, computed_at: null }, cur, 0.8, "2026-11-13T11:59:00Z", now)).toEqual({ ok: false, reason: "cutoff_inside_embargo" });
    expect(mlSnapshotDecision(snap, cur, 0.8, "2026-11-12T11:55:30Z", now)).toMatchObject({ ok: true }); // 30 s of clock jitter
    expect(mlSnapshotDecision({ ...snap, computed_at: null }, cur, 0.8, "2026-11-12T12:05:00Z", now)).toMatchObject({ ok: true }); // runner skew
  });
  it("the embargo is the runner's EMBARGO (ml/cs2ml/features.py)", () => {
    const py = readFileSync(join(process.cwd(), "ml/cs2ml/features.py"), "utf8");
    const m = /^EMBARGO\s*=\s*([\d.]+)\s*\*\s*([\d.]+)/m.exec(py);
    expect(m && Number(m[1]) * Number(m[2]) * 1000).toBe(ML_DATA_EMBARGO_MS);
  });
  it("during a reschedule, a forecast for the ORIGINAL start that arrives after it is refused (R16)", () => {
    // planned 12:00 (snapshot), moved to 15:00 (current), recorded at 12:30: inside the 6-h drift, after the planned start
    const at = Date.parse("2026-11-13T12:30:00Z");
    const planned = { ...snap, scheduled_at: "2026-11-13T12:00:00Z", computed_at: "2026-11-13T11:50:00Z" };
    const moved = { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: "2026-11-13T15:00:00Z" };
    expect(mlSnapshotDecision(planned, moved, 0.8, "2026-11-12T11:50:00Z", at)).toEqual({ ok: false, reason: "kickoff_passed" });
    // the same forecast recorded before the planned start is still accepted (drift within 6 h)
    expect(mlSnapshotDecision(planned, moved, 0.8, "2026-11-12T11:50:00Z", Date.parse("2026-11-13T11:55:00Z")).ok).toBe(true);
  });
  it("rejects a row without identity (never pastes p1 on the current slots)", () => {
    expect(readSnapshot({ team1_prob: 0.8 })).toBeNull();
    expect(mlSnapshotDecision(null, { team1_id: "A", team2_id: "B", format: "BO3", scheduled_at: kick }, 0.8, cut, now))
      .toEqual({ ok: false, reason: "snapshot_missing" });
  });
});

/* The real writer: mlRecordPredictions / mlRecordResearchForecasts against an in-memory DB. */
const inserted: any[] = [];
let match: any = { id: "m1", team1_id: "B", team2_id: "A", format: "BO3", scheduled_at: kick };
function q(table: string) {
  const c: any = {
    select: () => c, eq: () => c, in: () => c, order: () => c, limit: () => c, gte: () => c, is: () => c, neq: () => c,
    upsert: (rows: any[]) => { inserted.push(...rows); return { select: async () => ({ data: rows.map(() => ({ id: "x" })), error: null }) }; },
    then: (res: (x: unknown) => unknown) => Promise.resolve(res({
      data: table === "matches" ? [match] : table === "ml_model_versions"
        ? [{ version: "lgbm-20261113-aaaa1111", family: "lgbm", status: "challenger", params: {} }] : [],
      error: null })),
  };
  return c;
}
const db: any = { from: q };

describe("ML writers use the runner's identity (audit A2)", () => {
  beforeEach(() => { inserted.length = 0; vi.useFakeTimers(); vi.setSystemTime(now); });
  afterEach(() => vi.useRealTimers());
  const row = (v: string) => ({ match_id: "m1", model_version: v, team1_prob: 0.8, data_cutoff_at: cut, snapshot: snap, features: {} });

  it("mlRecordPredictions orients the swapped slots and keeps the original snapshot", async () => {
    const { mlRecordPredictions } = await import("@/lib/ml-platform.server");
    const r = await mlRecordPredictions(db, [row("lgbm-20261113-aaaa1111")]);
    expect(r.recorded).toBe(1);
    expect(inserted[0]).toMatchObject({ team1_id: "B", team2_id: "A", team1_prob: 0.2, chosen_team_id: "A" });
    expect(inserted[0].inputs).toMatchObject({ oriented: true, snapshot: { team1_id: "A", team2_id: "B", team1_prob: 0.8 } });
  });
  it("every recorded forecast carries the run it came from, and the digest is in its hash (re-audit F02)", async () => {
    const { mlRecordPredictions, mlRunRef } = await import("@/lib/ml-platform.server");
    const run = mlRunRef({ dataHash: "73C00DB504BD5863", codeSha: "2fcf7fe3a1b2", runId: "43562080501" });
    expect(run).toEqual({ dataHash: "73c00db504bd5863", codeSha: "2fcf7fe3a1b2", runId: "43562080501" });
    expect(mlRunRef({ dataHash: "x;drop", codeSha: "zz", runId: "12a" })).toEqual({ dataHash: null, codeSha: null, runId: null });
    await mlRecordPredictions(db, [row("lgbm-20261113-aaaa1111")], run);
    expect(inserted[0].inputs.run).toEqual(run);
    await mlRecordPredictions(db, [row("lgbm-20261113-aaaa1111")], { ...run, dataHash: "0000000000000000" });
    expect(inserted[1].feature_hash).not.toBe(inserted[0].feature_hash);
  });
  it("mlRecordResearchForecasts rejects a replaced opponent and reports why", async () => {
    match = { ...match, team1_id: "A", team2_id: "C" };
    const { mlRecordResearchForecasts } = await import("@/lib/ml-platform.server");
    const r = await mlRecordResearchForecasts(db, [row("lgbm-players-v1")]);
    expect(r).toMatchObject({ recorded: 0, rejected: 1, rejectedByReason: { teams_changed: 1 } });
    expect(inserted).toHaveLength(0);
  });
  it("the contextual research shadows (re-audit item 20) go through the same checks, with their source and run", async () => {
    match = { id: "m1", team1_id: "B", team2_id: "A", format: "BO3", scheduled_at: kick };
    const { mlRecordResearchForecasts, mlRunRef, RESEARCH_SHADOW_VERSIONS } = await import("@/lib/ml-platform.server");
    const run = mlRunRef({ dataHash: "30c2e775aaecf7bb", codeSha: "6c9b56c61470", runId: "43593448896" });
    const r = await mlRecordResearchForecasts(db, [row("contextual-critic-v1/both-l100"), row("contextual-critic-v1/critic-l100")], run);
    expect(r).toMatchObject({ recorded: 1, rejected: 1 });            // the variant that failed is never recorded
    expect(inserted[0]).toMatchObject({ model_version: "contextual-critic-v1/both-l100", team1_prob: 0.2, model_role: "challenger" });
    expect(inserted[0].inputs).toMatchObject({ source: "github-actions-ml-contextual", oddsUsed: false, run });
    // The Python runner sends exactly the allowed names (contextual.LIVE + live_version).
    const py = readFileSync(join(process.cwd(), "ml/cs2ml/contextual.py"), "utf8");
    const live = /^LIVE = \{([^}]*)\}/m.exec(py)![1]!;
    const names = [...live.matchAll(/"(\w+)":\s*([\d.]+)/g)].map(([, n, lam]) => `contextual-critic-v1/${n}-l${Number(lam)}`);
    expect(names.sort()).toEqual(RESEARCH_SHADOW_VERSIONS.filter((v) => v.startsWith("contextual-critic-v1/")).sort());
  });
});
