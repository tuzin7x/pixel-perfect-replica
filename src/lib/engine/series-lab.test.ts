import { describe, expect, it } from "vitest";
import { buildSeriesLabForecasts, SHADOW_GLICKO, SHADOW_ENSEMBLE } from "./series-lab";
import { SHADOW_GLICKO_VERSION, SHADOW_ENSEMBLE_VERSION, SHADOW_CHALLENGERS } from "./shadow-forecast";
import { Glicko } from "./glicko";
import { fitLogistic, predictLogistic } from "./ensemble";
import { PlayerRating, RosterBook } from "./player-rating";

const iso = (h: number) => new Date(Date.parse("2026-10-01T00:00:00Z") + h * 3600_000).toISOString();
const fin = (i: number, a: string, b: string, aWon: boolean, h: number) => ({ id: "m" + i, scheduled_at: iso(h), format: "BO3",
  team1_id: a, team2_id: b, team1_score: aWon ? 2 : 0, team2_score: aWon ? 0 : 2 });
describe("series lab", () => {
  it("registers glicko and ensemble in the challenger queue", () => {
    expect(SHADOW_GLICKO).toBe(SHADOW_GLICKO_VERSION);
    expect(SHADOW_ENSEMBLE).toBe(SHADOW_ENSEMBLE_VERSION);
    expect(SHADOW_CHALLENGERS).toEqual(expect.arrayContaining([SHADOW_GLICKO, SHADOW_ENSEMBLE]));
  });
  it("glicko widens uncertainty with inactivity and favours the winner", () => {
    const g = new Glicko();
    for (let i = 0; i < 10; i++) g.update("a", "b" + i, true, i * 86400_000);
    expect(g.win("a", "z", 10 * 86400_000)).toBeGreaterThan(0.7);
    expect(g.get("a", 200 * 86400_000).rd).toBeGreaterThan(g.get("a", 10 * 86400_000).rd);
  });
  it("uses only results available before the cutoff and stays 50% for unknown teams", () => {
    const hist = [...Array.from({ length: 30 }, (_, i) => fin(i, "a", "x" + i, true, i * 10)), fin(99, "a", "b", false, 400)];
    const cutoff = Date.parse(iso(402)); // the 400h series (BO3, 5h) is not available yet
    const [r] = buildSeriesLabForecasts(hist, [{ id: "t", scheduled_at: iso(410), format: "BO3", team1_id: "a", team2_id: "b" }], cutoff);
    expect(r!.glicko).toBeGreaterThan(0.5);
    const [u] = buildSeriesLabForecasts(hist, [{ id: "u", scheduled_at: iso(410), format: "BO3", team1_id: "p", team2_id: "q" }], cutoff);
    expect(u!.glicko).toBeCloseTo(0.5, 5);
  });
  it("logistic ensemble learns a signal and is bounded", () => {
    const X = Array.from({ length: 200 }, (_, i) => [i % 2 ? 1 : -1]);
    const m = fitLogistic(X, X.map((x) => (x[0]! > 0 ? 1 : 0)), ["s"]);
    expect(predictLogistic(m, [1])).toBeGreaterThan(0.8);
    expect(predictLogistic(m, [-1])).toBeLessThan(0.2);
  });
  it("player ratings follow a player to a new team", () => {
    const book = new RosterBook();
    book.add("t1", 0, ["p1", "p2", "p3", "p4", "p5"]);
    expect(book.at("t1", 86400_000)).toHaveLength(5);
    const pr = new PlayerRating();
    const r = ["p1", "p2", "p3", "p4", "p5"];
    for (let i = 0; i < 20; i++) pr.update("t1", "x" + i, r, null, true);
    expect(pr.strength("t2", ["p1", "p2", "p3", "q4", "q5"]).r).toBeGreaterThan(1500);
  });
});
