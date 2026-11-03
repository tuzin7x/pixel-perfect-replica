import { describe, expect, it } from "vitest";
import {
  prepareMatches, walkV4, seriesFromMap, metricsV4, wilson, selectOnValidation, pairedDelta, pickThreshold,
  applyThreshold, ensembleRows, byFormat, V4_BASELINE, V4_GRID, type V4Raw, type V4Match,
} from "./ai-v4-lab";

const H = 3600_000;
const raw = (id: string, h: number, a: string, b: string, sa: number | null, sb: number | null, format: string | null = "BO3", status = "finished"): V4Raw =>
  ({ id, scheduled_at: h === -1 ? null : new Date(Date.UTC(2026, 9, 1) + h * H).toISOString(), status, format, team1_id: a, team2_id: b, team1_score: sa, team2_score: sb });

describe("prepareMatches", () => {
  it("excludes cancelled, draws, inconsistent scores, missing dates and duplicate ids", () => {
    const { matches, excluded } = prepareMatches([
      raw("ok", 0, "A", "B", 2, 1),
      raw("ok", 1, "A", "B", 2, 0), // duplicate id
      raw("draw", 2, "A", "B", 1, 1),
      raw("bad", 3, "A", "B", 3, 1, "BO3"),
      raw("bo1", 4, "A", "B", 2, 0, "BO1"),
      raw("cancel", 5, "A", "B", null, null, "BO3", "cancelled"),
      raw("postponed", 6, "A", "B", 2, 0, "BO3", "postponed"),
      raw("nodate", -1, "A", "B", 2, 0),
      raw("nofmt", 7, "A", "B", 2, 0, null),
      raw("same", 8, "A", "A", 2, 0),
      raw("bo5", 9, "C", "D", 1, 3, "BO5"),
    ]);
    expect(matches.map(m => m.id)).toEqual(["ok", "bo5"]);
    expect(excluded).toMatchObject({ duplicate_id: 1, bad_score: 3, not_finished: 2, no_date: 1, bad_format: 1, same_team: 1 });
  });
  it("never merges teams by name: identity is the team id", () => {
    const { matches } = prepareMatches([raw("1", 0, "id-1", "id-2", 2, 0), raw("2", 1, "id-1b", "id-2", 2, 0)]);
    expect(new Set(matches.map(m => m.a)).size).toBe(2);
  });
  it("orders chronologically with id as tie-break regardless of input order", () => {
    const { matches } = prepareMatches([raw("b", 5, "A", "B", 2, 0), raw("a", 5, "C", "D", 2, 0), raw("c", 1, "E", "F", 2, 0)]);
    expect(matches.map(m => m.id)).toEqual(["c", "a", "b"]);
  });
});

describe("series parametrisation", () => {
  it("maps one map probability to BO1/BO3/BO5 consistently", () => {
    expect(seriesFromMap(0.6, "BO1")).toBeCloseTo(0.6);
    expect(seriesFromMap(0.6, "BO3")).toBeCloseTo(0.648);
    expect(seriesFromMap(0.6, "BO5")).toBeCloseTo(0.68256);
    expect(seriesFromMap(0.5, "BO5")).toBeCloseTo(0.5);
  });
});

const m = (id: string, h: number, a: string, b: string, sa: number, sb: number, format: V4Match["format"] = "BO3"): V4Match =>
  ({ id, at: Date.UTC(2026, 9, 1) + h * H, a, b, sa, sb, format });

describe("walkV4 leakage guards", () => {
  it("a result cannot influence a match that starts within 24h", () => {
    const rows = walkV4([m("1", 0, "A", "B", 2, 0), m("2", 23, "A", "B", 2, 0), m("3", 25, "A", "B", 2, 0)], V4_BASELINE);
    expect(rows[1]!.p).toBe(0.5);
    expect(rows[2]!.p).toBeGreaterThan(0.5);
  });
  it("changing a future result never changes past predictions", () => {
    const base = [m("1", 0, "A", "B", 2, 0), m("2", 30, "B", "C", 2, 1), m("3", 60, "A", "C", 2, 0)];
    const flipped = [...base.slice(0, 2), m("3", 60, "A", "C", 0, 2)];
    for (const p of V4_GRID.slice(0, 6)) {
      const x = walkV4(base, p), y = walkV4(flipped, p);
      expect(x.map(r => r.p)).toEqual(y.map(r => r.p));
    }
  });
  it("is deterministic and keeps probabilities inside (0,1)", () => {
    const ms = Array.from({ length: 200 }, (_, i) => m(String(i), i * 30, "A", "B", 2, 0));
    const a = walkV4(ms, { ...V4_BASELINE, k: 400 }), b = walkV4(ms, { ...V4_BASELINE, k: 400 });
    expect(a).toEqual(b);
    expect(a.every(r => r.p >= 0.01 && r.p <= 0.99)).toBe(true);
    expect(metricsV4(a).logLoss).toBeLessThan(Infinity);
  });
  it("glicko map unit produces valid probabilities with zero BO5 history", () => {
    const rows = walkV4([m("1", 0, "A", "B", 2, 1), m("2", 30, "A", "B", 3, 1, "BO5")], { family: "glicko", unit: "map", k: 25, halfLifeDays: 0, slot: 0, temp: 1 });
    expect(rows[1]!.p).toBeGreaterThan(0.5);
    expect(rows[1]!.p).toBeLessThan(0.99);
  });
});

describe("metrics", () => {
  it("counts an exact 50% as half a hit, never as a team1 win", () => {
    const r = metricsV4([{ id: "x", at: 0, format: "BO3", p: 0.5, y: 1, nA: 0, nB: 0 }, { id: "y", at: 0, format: "BO3", p: 0.5, y: 0, nA: 0, nB: 0 }]);
    expect(r.accuracy).toBe(0.5);
    expect(r.coinFlips).toBe(2);
  });
  it("clamps 0/1 probabilities so log loss stays finite", () => {
    const r = metricsV4([{ id: "x", at: 0, format: "BO1", p: 0, y: 1, nA: 0, nB: 0 }]);
    expect(Number.isFinite(r.logLoss!)).toBe(true);
  });
  it("reports null, not 0%, for an empty format (zero BO5)", () => {
    const f = byFormat([{ id: "x", at: 0, format: "BO3", p: 0.7, y: 1, nA: 0, nB: 0 }]);
    expect(f.BO5.n).toBe(0);
    expect(f.BO5.accuracy).toBeNull();
    expect(f.BO5.wilson95).toBeNull();
  });
  it("Wilson interval is wide for small N (5 BO5 series at 60%)", () => {
    const w = wilson(3, 5)!;
    expect(w.lower).toBeLessThan(0.25);
    expect(w.upper).toBeGreaterThan(0.85);
  });
  it("Wilson rejects fractional successes (half-point ties are not binomial)", () => {
    expect(() => wilson(233.5, 401)).toThrow();
  });
  it("computes the Wilson CI only on effective binary picks, excluding 50% coin flips", () => {
    const row = (i: number, p: number, y: 0 | 1) => ({ id: String(i), at: 0, format: "BO3" as const, p, y, nA: 0, nB: 0 });
    // 6 correct, 4 wrong decided picks + 3 exact 50% ties.
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => row(i, 0.7, 1)),
      ...Array.from({ length: 4 }, (_, i) => row(10 + i, 0.7, 0)),
      row(20, 0.5, 1), row(21, 0.5, 0), row(22, 0.5, 1),
    ];
    const m = metricsV4(rows);
    expect(m.n).toBe(13);
    expect(m.correct).toBe(7.5);
    expect(m.accuracy).toBeCloseTo(7.5 / 13);
    expect(m.coinFlips).toBe(3);
    expect(m.decided).toBe(10);
    expect(m.decidedCorrect).toBe(6);
    expect(m.decidedAccuracy).toBeCloseTo(0.6);
    expect(m.coverage).toBeCloseTo(10 / 13);
    expect(m.wilson95).toEqual(wilson(6, 10));
    // Brier/log loss still cover all 13 games, ties included.
    expect(m.brier).toBeCloseTo((6 * 0.09 + 4 * 0.49 + 3 * 0.25) / 13);
  });
  it("all-tie sample has a descriptive accuracy but no binary CI", () => {
    const m = metricsV4([{ id: "x", at: 0, format: "BO5", p: 0.5, y: 1, nA: 0, nB: 0 }]);
    expect(m.accuracy).toBe(0.5);
    expect(m.decided).toBe(0);
    expect(m.decidedAccuracy).toBeNull();
    expect(m.wilson95).toBeNull();
    expect(m.coverage).toBe(0);
  });
  it("ECE is zero for perfectly calibrated bins", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i), at: 0, format: "BO3" as const, p: 0.6, y: (i < 6 ? 1 : 0) as 0 | 1, nA: 0, nB: 0 }));
    expect(metricsV4(rows).ece).toBeCloseTo(0);
  });
});

describe("protocol", () => {
  const rows = (ps: number[], ys: number[], at = 0) => ps.map((p, i) => ({ id: `r${i}`, at: at + i * H, format: "BO3" as const, p, y: ys[i] as 0 | 1, nA: 9, nB: 9 }));
  it("selection reads only the validation window", () => {
    const good = rows([0.9, 0.9, 0.1, 0.1], [1, 1, 0, 0]);
    const bad = rows([0.1, 0.1, 0.9, 0.9], [1, 1, 0, 0]);
    // validation = first 2 rows; "bad" is better only on the last two (test)
    const tricky = rows([0.9, 0.9, 0.9, 0.9], [1, 1, 0, 0]);
    expect(selectOnValidation([{ key: "tricky", rows: tricky }, { key: "bad", rows: bad }], 0, 2 * H).key).toBe("tricky");
    expect(selectOnValidation([{ key: "bad", rows: bad }, { key: "good", rows: good }], 0, 2 * H).key).toBe("good");
  });
  it("paired delta is reproducible with a fixed seed and aligned by id", () => {
    const a = rows([0.6, 0.4, 0.7, 0.3], [1, 0, 1, 1]), b = rows([0.7, 0.3, 0.8, 0.4], [1, 0, 1, 1]);
    expect(pairedDelta(a, b, 200, 1)).toEqual(pairedDelta(a, b, 200, 1));
    expect(pairedDelta(a, b, 200, 1).logLoss!.mean).toBeGreaterThan(0);
  });
  it("ensemble refuses misaligned walks", () => {
    expect(() => ensembleRows(rows([0.6], [1]), [{ id: "other", at: 0, format: "BO3", p: 0.6, y: 1, nA: 0, nB: 0 }])).toThrow();
  });
  it("selective threshold declares abstentions and returns null without enough validation picks", () => {
    expect(pickThreshold(rows([0.7, 0.7], [1, 1]))).toBeNull();
    const many = rows(Array(50).fill(0.7), Array(50).fill(1));
    expect(pickThreshold(many)).toBe(0.5);
    const r = applyThreshold(rows([0.7, 0.55, 0.5], [1, 0, 1]), 0.6);
    expect(r.metrics.n).toBe(1);
    expect(r.abstentions).toBe(2);
  });
});
