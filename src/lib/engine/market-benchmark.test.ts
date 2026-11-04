import { describe, expect, it } from "vitest";
import { marketBenchmark, marketImplied, valueSimulation, MARKET_MIN_N, type MarketSnapshot } from "./market-benchmark";
import type { ShadowRow } from "./shadow-forecast";

const KO = "2026-11-04T18:00:00+00:00";
const snap = (id: string, a1: number, a2: number, o: Partial<MarketSnapshot> = {}): MarketSnapshot => ({
  match_id: id, team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: KO, observed_at: "2026-11-04T17:50:00+00:00",
  team1_ask: a1, team1_bid: null, team2_ask: a2, team2_bid: null, tradeable: true, ...o });
const fr = (id: string, version: string, p: number, won: boolean | null, o: Partial<ShadowRow> = {}): ShadowRow => ({
  id: id + version, match_id: id, model_version: version, model_role: "champion", team1_id: "a", team2_id: "b", format: "BO3",
  scheduled_at: KO, created_at: "2026-11-04T12:00:00+00:00", team1_prob: p, outcome: won === null ? "pending" : "settled",
  team1_won: won, settle_reason: null, ...o });

describe("marketImplied", () => {
  it("de-vigs the two sides and uses mids when a sane bid exists", () => {
    expect(marketImplied({ team1_ask: 0.6, team2_ask: 0.5, team1_bid: null, team2_bid: null })).toBeCloseTo(0.6 / 1.1, 12);
    expect(marketImplied({ team1_ask: 0.62, team1_bid: 0.58, team2_ask: 0.44, team2_bid: 0.4 })).toBeCloseTo(0.6 / 1.02, 12);
    expect(marketImplied({ team1_ask: "0.5", team2_ask: "0.5", team1_bid: null, team2_bid: null })).toBeCloseTo(0.5, 12);
  });
  it("needs both asks inside (0,1)", () => {
    expect(marketImplied({ team1_ask: null, team2_ask: 0.5, team1_bid: null, team2_bid: null })).toBeNull();
    expect(marketImplied({ team1_ask: 1, team2_ask: 0.5, team1_bid: null, team2_bid: null })).toBeNull();
  });
});

describe("valueSimulation", () => {
  it("bets only with edge >= minEdge, priced at the ask", () => {
    const v = valueSimulation([
      { p1: 0.7, ask1: 0.6, ask2: 0.45, team1Won: true },   // edge 0.10 on team1 → +0.6667
      { p1: 0.3, ask1: 0.6, ask2: 0.45, team1Won: true },   // edge 0.25 on team2 → -1
      { p1: 0.61, ask1: 0.6, ask2: 0.45, team1Won: true },  // edge 0.01 → no bet
    ], 0.03);
    expect(v.bets).toBe(2);
    expect(v.wins).toBe(1);
    expect(v.profit).toBeCloseTo(1 / 0.6 - 1 - 1, 12);
    expect(v.roi).toBeCloseTo((1 / 0.6 - 2) / 2, 12);
  });
});

describe("marketBenchmark", () => {
  it("pairs only settled forecasts with a usable pre-kickoff snapshot of the same fixture", () => {
    const rows = [fr("ok", "elo", 0.7, true), fr("pending", "elo", 0.7, null), fr("late", "elo", 0.7, true),
      fr("teams", "elo", 0.7, true), fr("thin", "elo", 0.7, true), fr("ok", "v6", 0.4, true)];
    const snaps = [snap("ok", 0.55, 0.5), snap("pending", 0.5, 0.5), snap("late", 0.5, 0.5, { observed_at: "2026-11-04T18:01:00+00:00" }),
      snap("teams", 0.5, 0.5, { team2_id: "x" }), snap("thin", 0.5, 0.5, { tradeable: false })];
    const [elo, v6] = marketBenchmark(rows, snaps, ["elo", "v6"]);
    expect(elo!.n).toBe(1);
    expect(elo!.verdict).toBe("amostra insuficiente");
    expect(elo!.modelLogLoss!).toBeLessThan(elo!.marketLogLoss!);
    expect(v6!.n).toBe(1);
    expect(v6!.modelAccuracy).toBe(0);
  });
  it("concludes only with enough pairs, and says so when the market is better", () => {
    const rows: ShadowRow[] = [], snaps: MarketSnapshot[] = [];
    for (let i = 0; i < MARKET_MIN_N + 20; i++) {
      const won = i % 4 !== 0; // team1 wins 75%; market says ~75%, model says 50/50
      rows.push(fr(`m${i}`, "coin", 0.5, won));
      snaps.push(snap(`m${i}`, 0.75, 0.27));
    }
    const [coin] = marketBenchmark(rows, snaps, ["coin"]);
    expect(coin!.n).toBe(MARKET_MIN_N + 20);
    expect(coin!.verdict).toBe("mercado melhor que o modelo (IC95 < 0)");
    // A 50/50 model "sees value" on the 27¢ underdog every time — and loses money.
    expect(coin!.value.bets).toBe(MARKET_MIN_N + 20);
    expect(coin!.value.roi!).toBeLessThan(0);
  });
  it("empty ledgers report no quotes", () => {
    expect(marketBenchmark([], [], ["elo"])[0]).toMatchObject({ n: 0, verdict: "sem cotações registradas", modelLogLoss: null });
  });
});
