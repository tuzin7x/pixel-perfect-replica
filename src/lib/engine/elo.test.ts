import { describe, expect, it } from "vitest";
import { buildEloReport, eloProbability, isResolvedMatch } from "./elo";
import type { EloFixture } from "./elo";
const fixture = (n: number, winner: "a" | "b"): EloFixture => ({
  id: "past-" + n,
  team1Id: "a",
  team2Id: "b",
  scheduledAt: new Date(Date.UTC(2026, 0, n + 1)).toISOString(),
  status: "finished",
  team1Score: winner === "a" ? 2 : 1,
  team2Score: winner === "b" ? 2 : 1,
});
describe("Elo without betting odds", () => {
  it("starts unbiased and shifts ratings toward confirmed winner", () => {
    const report = buildEloReport([
      fixture(0, "a"),
      { ...fixture(1, "a"), status: "upcoming", team1Score: null, team2Score: null },
    ], 1);
    expect(eloProbability(1500, 1500)).toBeCloseTo(0.5);
    expect(report.finishedCount).toBe(1);
    expect(report.teams.find(t => t.id === "a")!.rating).toBeGreaterThan(1500);
    expect(report.teams.find(t => t.id === "b")!.rating).toBeLessThan(1500);
  });
  it("does not use upcoming or live games to train rankings", () => {
    const one = buildEloReport([fixture(0,"a")]);
    const two = buildEloReport([
      fixture(0,"a"),
      {...fixture(1,"b"), status:"live"},
      {...fixture(2,"b"), status:"upcoming"},
    ]);
    expect(two.teams).toEqual(one.teams);
  });
  it("rejects draws, incomplete scores, and missing opponents", () => {
    expect(isResolvedMatch({...fixture(0,"a"),team1Score:1,team2Score:1})).toBe(false);
    expect(isResolvedMatch({...fixture(0,"a"),team1Id:null})).toBe(false);
    expect(isResolvedMatch({...fixture(0,"a"),status:"running"})).toBe(false);
  });
  it("excludes invalid and fractional provider scores from Elo and training",()=>{
    const source=fixture(0,"a");
    expect(isResolvedMatch({...source,team1Score:-1})).toBe(false);
    expect(isResolvedMatch({...source,team1Score:1.5})).toBe(false);
    expect(isResolvedMatch({...source,scheduledAt:"not-a-date"})).toBe(false);
    expect(buildEloReport([source,{...source,id:"bad",team1Score:-2}])
      .finishedCount).toBe(1);
  });
  it("reports no credible predictions or metrics without enough confirmed history", () => {
    const list = [...Array.from({length:10}, (_,i) => fixture(i, "a")), {
      ...fixture(11,"b"), status:"upcoming",team1Score:null,team2Score:null,
    }];
    const report = buildEloReport(list);
    expect(report.predictions[0]?.sufficientData).toBe(false);
    expect(report.evaluation.count).toBe(0);
    expect(report.evaluation.brier).toBeNull();
  });
  it("does not train on partial or impossible scores for a known series format", () => {
    const source = {...fixture(0, "a"), format: "BO3"};
    const invalid = [
      {...source, id: "partial", team1Score: 1, team2Score: 0},
      {...source, id: "over-target", team1Score: 3, team2Score: 1},
      {...source, id: "both-finished", team1Score: 3, team2Score: 2},
      {...source, id: "bo5-partial", format: "BO5", team1Score: 2, team2Score: 1},
    ];
    for (const row of invalid) expect(isResolvedMatch(row)).toBe(false);
    expect(buildEloReport([source, ...invalid]).finishedCount).toBe(1);
  });
  it("walk-forward evaluates without using future results", () => {
    const past = Array.from({length:80}, (_,i) => fixture(i,i % 3 === 0 ? "b" : "a"));
    const report = buildEloReport(past);
    expect(report.evaluation.count).toBeGreaterThan(0);
    expect(report.evaluation.brier).toBeGreaterThanOrEqual(0);
    expect(report.evaluation.logLoss).toBeGreaterThan(0);
  });
});
