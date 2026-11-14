import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mlSnapshotDecision, readSnapshot } from "./ml-snapshot";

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
  it("mlRecordResearchForecasts rejects a replaced opponent and reports why", async () => {
    match = { ...match, team1_id: "A", team2_id: "C" };
    const { mlRecordResearchForecasts } = await import("@/lib/ml-platform.server");
    const r = await mlRecordResearchForecasts(db, [row("lgbm-players-v1")]);
    expect(r).toMatchObject({ recorded: 0, rejected: 1, rejectedByReason: { teams_changed: 1 } });
    expect(inserted).toHaveLength(0);
  });
});
