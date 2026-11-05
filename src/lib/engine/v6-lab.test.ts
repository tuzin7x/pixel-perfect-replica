import { describe, expect, it } from "vitest";
import { walkV4, type V4Raw } from "./ai-v4-lab";
import { prepareV6, selectiveTable, tierIndex, v6AvailableAt, walkV6, V6_GRID, V6_OFF, V6_SHADOW_PARAMS, V6_SERIES_DURATION_MS, type V6Raw } from "./v6-lab";

const H = 3600_000;
const T0 = Date.UTC(2026, 8, 1);
const iso = (t: number) => new Date(t).toISOString();
const row = (id: string, at: number, a: string, b: string, sa: number, sb: number, o: Partial<V6Raw> = {}): V6Raw =>
  ({ id, scheduled_at: iso(at), status: "finished", format: "BO3", team1_id: a, team2_id: b, team1_score: sa, team2_score: sb, ...o });

function synthetic(n: number, seed = 11): V4Raw[] {
  let x = seed;
  const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  const out: V4Raw[] = [];
  for (let i = 0; i < n; i++) {
    const a = `t${Math.floor(rnd() * 12)}`; let b = `t${Math.floor(rnd() * 12)}`; if (a === b) b = a === "t0" ? "t1" : "t0";
    const f = rnd() < 0.25 ? "BO1" : "BO3";
    const w = rnd() < 0.5 + (Number(a.slice(1)) - Number(b.slice(1))) / 40;
    const loser = f === "BO1" ? 0 : rnd() < 0.5 ? 0 : 1, need = f === "BO1" ? 1 : 2;
    out.push({ id: `m${i}`, scheduled_at: iso(T0 + i * 3 * H), status: "finished", format: f,
      team1_id: a, team2_id: b, team1_score: w ? need : loser, team2_score: w ? loser : need });
  }
  return out;
}

describe("tier parsing", () => {
  it("maps PandaScore letters, unknown/unranked to null", () => {
    expect([tierIndex("s"), tierIndex("A"), tierIndex("b"), tierIndex("c"), tierIndex("d")]).toEqual([2, 1, 0, -1, -2]);
    expect([tierIndex("unranked"), tierIndex(null), tierIndex(undefined), tierIndex("")]).toEqual([null, null, null, null]);
  });
  it("reads the plain field or the PostgREST embed", () => {
    const { matches } = prepareV6([row("x", T0, "a", "b", 2, 0, { tier: "s" }), row("y", T0 + H, "a", "b", 2, 0, { tournament: { tier: "d" } })]);
    expect(matches.map(m => m.tier)).toEqual([2, -2]);
  });
});

describe("walkV6", () => {
  it("with every V6 idea off it is exactly the map-unit Elo of the V4 lab (sanity anchor)", () => {
    const raw = synthetic(400);
    const { matches } = prepareV6(raw);
    const v6 = walkV6(matches, V6_OFF).map(r => r.p);
    const v4 = walkV4(matches, { family: "elo", unit: "map", k: V6_OFF.kMap, halfLifeDays: 0, slot: 0, temp: 1 }).map(r => r.p);
    expect(v6.length).toBe(v4.length);
    v6.forEach((p, i) => expect(p).toBeCloseTo(v4[i]!, 12));
  });

  it("tier prior: two debutants differ only when tierStep > 0", () => {
    const { matches } = prepareV6([row("x", T0, "new-s", "new-c", 2, 0, { tier: "s" })]);
    // Same event tier for both → no difference; the prior is about where a team first appears.
    expect(walkV6(matches, V6_SHADOW_PARAMS)[0]!.p).toBeCloseTo(0.5, 12);
    const seeded = prepareV6([
      row("s1", T0, "S", "S2", 2, 1, { tier: "s" }),
      row("c1", T0, "C", "C2", 2, 1, { tier: "c" }),
      row("x", T0 + 100 * H, "S", "C", 2, 0, { tier: "b" }),
    ]).matches;
    const withPrior = walkV6(seeded, { ...V6_SHADOW_PARAMS, provisionalBoost: 0, kMap: 0 }).find(r => r.id === "x")!;
    const noPrior = walkV6(seeded, { ...V6_SHADOW_PARAMS, provisionalBoost: 0, kMap: 0, tierStep: 0 }).find(r => r.id === "x")!;
    expect(withPrior.priorA - withPrior.priorB).toBe(150);
    expect(withPrior.p).toBeGreaterThan(0.6);
    expect(noPrior.p).toBeCloseTo(0.5, 12);
  });

  it("map margin: a 2-0 moves ratings more than a 2-1", () => {
    const after = (sa: number, sb: number) => walkV6(prepareV6([row("r", T0, "A", "B", sa, sb), row("n", T0 + 48 * H, "A", "B", 2, 0)]).matches, V6_SHADOW_PARAMS)[1]!.p;
    expect(after(2, 0)).toBeGreaterThan(after(2, 1));
    expect(after(2, 1)).toBeGreaterThan(0.5);
  });

  it("provisional boost: the same result moves a new team further", () => {
    const after = (boost: number) => walkV6(prepareV6([row("r", T0, "A", "B", 2, 0), row("n", T0 + 48 * H, "A", "B", 2, 0)]).matches, { ...V6_SHADOW_PARAMS, provisionalBoost: boost })[1]!.p;
    expect(after(1.5)).toBeGreaterThan(after(0));
  });

  it("availability: a result counts only after series duration + lead (duration) or 24h (embargo)", () => {
    const ready = T0 + V6_SERIES_DURATION_MS.BO3 + V6_SHADOW_PARAMS.leadMs;
    const p = (next: number, params = V6_SHADOW_PARAMS) =>
      walkV6(prepareV6([row("r", T0, "A", "B", 2, 0), row("n", next, "A", "B", 2, 0)]).matches, params)[1]!.p;
    expect(p(ready - 1)).toBeCloseTo(0.5, 12);
    expect(p(ready)).toBeGreaterThan(0.5);
    const emb = { ...V6_SHADOW_PARAMS, availability: "embargo24h" as const, leadMs: 0 };
    expect(p(T0 + 24 * H - 1, emb)).toBeCloseTo(0.5, 12);
    expect(p(T0 + 24 * H, emb)).toBeGreaterThan(0.5);
    expect(v6AvailableAt({ at: T0, format: "BO5" }, "duration")).toBe(T0 + 8 * H);
  });

  it("never uses a fixture's own result, nor any later one", () => {
    const raw = synthetic(300);
    const base = walkV6(prepareV6(raw).matches, V6_SHADOW_PARAMS);
    const flipped = raw.map((r, i) => i === 299 ? { ...r, team1_score: r.team2_score, team2_score: r.team1_score } : r);
    const alt = walkV6(prepareV6(flipped).matches, V6_SHADOW_PARAMS);
    expect(alt.map(r => r.p)).toEqual(base.map(r => r.p));
  });

  it("asOf: prospective forecasts ignore results not yet available at recording time", () => {
    const now = T0 + 10 * H;
    const hist = (s1: number, s2: number) => prepareV6([row("old", T0, "A", "B", 2, 0), row("recent", now - 3 * H, "A", "B", s1, s2)]).matches;
    const target = { id: "up", at: now + 4 * H, a: "A", b: "B", sa: 0, sb: 0, format: "BO3" as const, tier: null };
    const run = (h: ReturnType<typeof hist>) => walkV6([...h, target], V6_SHADOW_PARAMS, { asOf: now, forecastOnly: new Set(["up"]) }).at(-1)!.p;
    // "recent" (BO3, 5h) is not finished-by-rule at `now`; flipping it changes nothing.
    expect(run(hist(2, 0))).toBe(run(hist(0, 2)));
    expect(run(hist(2, 0))).toBeGreaterThan(0.5);
  });

  it("grid is small, finite and pre-declared", () => {
    expect(V6_GRID.length).toBe(36);
    expect(V6_GRID.every(g => g.availability === "duration" ? g.leadMs === 6 * H : g.leadMs === 0)).toBe(true);
  });
});

describe("selectiveTable", () => {
  it("reports accuracy and coverage per threshold", () => {
    const rows = [0.8, 0.3, 0.52, 0.66].map((p, i) => ({ id: `${i}`, at: i, format: "BO3" as const, p, y: (i === 1 ? 1 : 1) as 0 | 1, nA: 9, nB: 9 }));
    const t = selectiveTable(rows, [0.6]);
    expect(t[0]).toMatchObject({ threshold: 0.6, picks: 3, correct: 2, coverage: 0.75 });
  });
});
