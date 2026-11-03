import { describe, expect, it } from "vitest";
import {
  computeV5Features, fitRidgeLogistic, prepareV5, stageKind, walkV5, v5LowConfidenceReasons, eventProgression,
  oddsBucketDiagnostic, V5_DEFAULT, V5_FEATURES, V5_PRIOR, type V5Match, type V5Raw,
} from "./v5-lab";
import { walkV4 } from "./ai-v4-lab";

const H = 3600_000;
const T0 = Date.UTC(2026, 9, 1);
const mm = (id: string, h: number, a: string, b: string, sa: number, sb: number, extra: Partial<V5Match> = {}): V5Match =>
  ({ id, at: T0 + h * H, a, b, sa, sb, format: "BO3", tournament: "T1", stage: "group", ...extra });

/** Deterministic synthetic league: hidden strengths, LCG outcomes. */
function league(n: number, seed = 42): V5Match[] {
  let x = seed;
  const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  const teams = Array.from({ length: 16 }, (_, i) => ({ id: `t${i}`, s: (i - 8) * 40 }));
  const out: V5Match[] = [];
  for (let i = 0; i < n; i++) {
    const a = teams[Math.floor(rnd() * 16)]!; let b = teams[Math.floor(rnd() * 16)]!;
    if (a === b) b = teams[(teams.indexOf(a) + 1) % 16]!;
    const pm = 1 / (1 + 10 ** ((b.s - a.s) / 400));
    let wa = 0, wb = 0; while (wa < 2 && wb < 2) (rnd() < pm ? wa++ : wb++);
    out.push(mm(`m${i}`, i * 6, a.id, b.id, wa, wb, { tournament: `T${Math.floor(i / 40)}`, stage: i % 40 > 30 ? "playoff" : "group" }));
  }
  return out;
}

describe("stageKind", () => {
  it("maps provider text to coarse phases and leaves unknown text unknown", () => {
    expect(stageKind("Playoffs")).toBe("playoff");
    expect(stageKind("Group B")).toBe("group");
    expect(stageKind("Gorup A")).toBe("group");
    expect(stageKind("Play-In Group C")).toBe("group");
    expect(stageKind("Regular Season")).toBe("group");
    expect(stageKind("Showmatch")).toBe("unknown");
    expect(stageKind(null)).toBe("unknown");
  });
});

describe("no odds in the features", () => {
  it("feature names contain nothing market-related", () => {
    for (const f of V5_FEATURES) expect(f).not.toMatch(/odd|price|market|implied|poly/i);
  });
  it("extra odds fields on the raw rows never change any prediction", () => {
    const base: V5Raw[] = league(400).map(m => ({ id: m.id, scheduled_at: new Date(m.at).toISOString(), status: "finished", format: "BO3",
      team1_id: m.a, team2_id: m.b, team1_score: m.sa, team2_score: m.sb, tournament_id: m.tournament, stage: m.stage }));
    const withOdds = base.map((r, i) => ({ ...r, team1_odds: 1.1 + (i % 7), market_price: 0.9, reference_odds: 4.76 }));
    const a = walkV5(prepareV5(base).matches).rows.map(r => r.p);
    const b = walkV5(prepareV5(withOdds as V5Raw[]).matches).rows.map(r => r.p);
    expect(b).toEqual(a);
  });
});

describe("temporal features", () => {
  it("results inside the 24h embargo do not move form, event or Elo", () => {
    const f = computeV5Features([mm("1", 0, "A", "B", 2, 0), mm("2", 23, "A", "B", 2, 0), mm("3", 25, "A", "B", 2, 0)], V5_DEFAULT);
    expect(f[1]!.x[1]).toBe(0); // elo logit 0 = 50%
    expect(f[1]!.missing.form).toBe(true);
    expect(f[2]!.x[1]).toBeGreaterThan(0);
    expect(f[2]!.missing.form).toBe(false);
  });
  it("changing a future result never changes past features or predictions", () => {
    const ms = league(500);
    const flipped = ms.map((m, i) => (i === 499 ? { ...m, sa: m.sb, sb: m.sa } : m));
    expect(computeV5Features(flipped, V5_DEFAULT).slice(0, 499)).toEqual(computeV5Features(ms, V5_DEFAULT).slice(0, 499));
    expect(walkV5(flipped).rows.slice(0, 499)).toEqual(walkV5(ms).rows.slice(0, 499));
  });
  it("rest uses only earlier kickoffs and is flagged missing without a previous match", () => {
    const f = computeV5Features([mm("1", 0, "A", "B", 2, 0), mm("2", 48, "A", "C", 2, 0)], V5_DEFAULT);
    expect(f[0]!.missing.rest).toBe(true);
    expect(f[1]!.missing.rest).toBe(true); // C has never played
    const g = computeV5Features([mm("1", 0, "A", "B", 2, 0), mm("2", 24, "C", "D", 2, 0), mm("3", 48, "A", "C", 2, 0)], V5_DEFAULT);
    expect(g[2]!.missing.rest).toBe(false);
    expect(g[2]!.x[4]).toBeGreaterThan(0); // A rested 2 days, C 1 day
  });
  it("event form only counts series of the same tournament", () => {
    const f = computeV5Features([mm("1", 0, "A", "B", 2, 0, { tournament: "X" }), mm("2", 30, "A", "B", 2, 0, { tournament: "Y" })], V5_DEFAULT);
    expect(f[1]!.x[3]).toBe(0);
    expect(f[1]!.missing.event).toBe(true);
  });
});

describe("fallback and walk-forward", () => {
  it("before minTrain rows exist the model equals pure map Elo and is flagged unfitted", () => {
    const ms = league(200);
    const v5 = walkV5(ms);
    const prior = walkV5(ms, V5_DEFAULT, { fixedPrior: true });
    expect(v5.refits).toHaveLength(0);
    expect(v5.rows.map(r => r.p)).toEqual(prior.rows.map(r => r.p));
    expect(v5.rows.every(r => !r.fitted)).toBe(true);
  });
  it("each refit only trains on rows whose result cleared the embargo", () => {
    const ms = league(900);
    const w = walkV5(ms);
    expect(w.refits.length).toBeGreaterThan(0);
    for (const r of w.refits) expect(r.n).toBe(ms.filter(m => m.at + 24 * H <= r.at).length);
  });
  it("is deterministic", () => {
    const ms = league(700);
    expect(walkV5(ms)).toEqual(walkV5(ms));
  });
  it("huge ridge penalty collapses to the prior (conservative fallback)", () => {
    const X = [[1, 0.5, 1, 0, 0, 0, 0, 0], [1, -0.5, -1, 0, 0, 0, 0, 0], [1, 0.2, 1, 0, 0, 0, 0, 0]];
    const b = fitRidgeLogistic(X, [0, 1, 0], V5_PRIOR, 1e9);
    b.forEach((v, i) => expect(v).toBeCloseTo(V5_PRIOR[i]!, 5));
  });
  it("recovers a real signal from enough data", () => {
    let s = 7; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const X: number[][] = [], y: number[] = [];
    for (let i = 0; i < 3000; i++) { const e = (rnd() - 0.5) * 2, f = rnd() - 0.5; X.push([1, e, f, 0, 0, 0, 0, 0]); y.push(rnd() < 1 / (1 + Math.exp(-(e + 2 * f))) ? 1 : 0); }
    const b = fitRidgeLogistic(X, y, V5_PRIOR, 1);
    expect(b[2]).toBeGreaterThan(1.2);
  });
  it("fitted V5 on a synthetic league is at least as good as the K24 series Elo", () => {
    const ms = league(1500);
    const v5 = walkV5(ms).rows.slice(600);
    const base = walkV4(ms, { family: "elo", unit: "series", k: 24, halfLifeDays: 0, slot: 0, temp: 1 }).slice(600);
    const ll = (rs: { p: number; y: number }[]) => rs.reduce((s, r) => s - (r.y * Math.log(r.p) + (1 - r.y) * Math.log(1 - r.p)), 0) / rs.length;
    expect(ll(v5)).toBeLessThanOrEqual(ll(base) + 0.005);
  });
});

describe("BO5 scarcity", () => {
  it("BO5 has no parameter of its own and is always flagged in the reasons", () => {
    const ms = league(400).map((m, i) => (i % 50 === 0 ? { ...m, format: "BO5" as const, sa: 3, sb: 1 } : m));
    const rows = walkV5(ms).rows.filter(r => r.format === "BO5");
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(v5LowConfidenceReasons(r).some(x => x.startsWith("BO5"))).toBe(true);
    expect(V5_FEATURES.some(f => /bo5/i.test(f))).toBe(false);
  });
});

describe("diagnostics", () => {
  it("event progression marks small buckets inconclusive", () => {
    const ms = league(60);
    const out = eventProgression(ms, walkV5(ms).rows, 1000);
    expect(out.every(b => b.status === "inconclusivo (amostra)")).toBe(true);
  });
  it("odds buckets are inconclusive below the minimum and never claim value", () => {
    const d = oddsBucketDiagnostic([{ odd: 4.76, modelP: 0.3, won: true }]);
    expect(d.find(b => b.bucket === "≥ 2,50")).toMatchObject({ n: 1, status: "inconclusivo (amostra)" });
  });
});
