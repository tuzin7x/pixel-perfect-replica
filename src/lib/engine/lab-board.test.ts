import { describe, expect, it } from "vitest";
import { labBoard, type LabRow, type LabSnapshot } from "./lab-board";

const C = "elo", X = "chal", Y = "other";
function rows(n: number, version: string, p: (i: number) => number, opts: { swap?: boolean; skip?: (i: number) => boolean } = {}): LabRow[] {
  return Array.from({ length: n }, (_, i) => i).filter((i) => !opts.skip?.(i)).map((i) => {
    const won = i % 3 !== 0; // team "a" wins 2/3
    const day = `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`;
    const base = { match_id: "m" + i, model_version: version, scheduled_at: day + "T18:00:00Z", created_at: day + "T10:00:00Z", outcome: "settled" };
    return opts.swap
      ? { ...base, team1_id: "b", team2_id: "a", team1_prob: 1 - p(i), team1_won: !won }
      : { ...base, team1_id: "a", team2_id: "b", team1_prob: p(i), team1_won: won };
  });
}
const snaps = (n: number): LabSnapshot[] => Array.from({ length: n }, (_, i) => {
  const day = `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`;
  return { match_id: "m" + i, team1_id: "a", team2_id: "b", scheduled_at: day + "T18:00:00Z", observed_at: day + "T17:50:00Z", tradeable: true,
    team1_ask: 0.68, team1_bid: 0.64, team2_ask: 0.36, team2_bid: 0.32 };
});

describe("labBoard", () => {
  it("scores challengers only on fixtures paired with the official Elo", () => {
    const all = [...rows(40, C, () => 0.6), ...rows(60, X, () => 0.6, { skip: (i) => i % 2 === 1 })];
    const [elo, x] = labBoard(all, [], C, [X], { B: 500 });
    expect(elo!.champion).toBe(true);
    expect(elo!.paired).toBe(40);
    expect(x!.paired).toBe(20); // even ids < 40 only
    expect(x!.model.decided).toBe(20);
    expect(x!.deltaVsElo!.mean).toBeCloseTo(0, 9);
    expect(x!.status).toMatch(/em teste \(20\/150/);
    expect(x!.model.wilson95).not.toBeNull();
  });
  it("orients a swapped challenger row before pairing", () => {
    const all = [...rows(30, C, () => 0.6), ...rows(30, X, () => 0.6, { swap: true })];
    const [, x] = labBoard(all, [], C, [X], { B: 300 });
    expect(x!.paired).toBe(30);
    expect(x!.deltaVsElo!.mean).toBeCloseTo(0, 9);
  });
  it("uses the market close and a Bonferroni interval wider than the IC95", () => {
    const all = [...rows(200, C, () => 0.55), ...rows(200, X, () => 0.66), ...rows(200, Y, () => 0.5)];
    const [elo, x] = labBoard(all, snaps(200), C, [X, Y], { B: 1000 });
    expect(elo!.deltaVsMarket!.n).toBe(200);
    expect(x!.deltaVsMarket!.n).toBe(200);
    expect(x!.deltaVsElo!.mean).toBeLessThan(0);
    expect(x!.deltaVsEloBonferroni!.lower).toBeLessThanOrEqual(x!.deltaVsElo!.lower);
    expect(x!.deltaVsEloBonferroni!.upper).toBeGreaterThanOrEqual(x!.deltaVsElo!.upper);
    expect(x!.status).toMatch(/melhor que o oficial/);
    expect(labBoard(all, snaps(200), C, [X, Y], { B: 1000 })).toEqual(labBoard(all, snaps(200), C, [X, Y], { B: 1000 }));
  });
  it("ignores quotes observed at or after kickoff and non-tradeable ones", () => {
    const s = snaps(10).map((x, i) => i < 5 ? { ...x, observed_at: x.scheduled_at! } : { ...x, tradeable: false });
    const [elo] = labBoard(rows(10, C, () => 0.6), s, C, [], { B: 200 });
    expect(elo!.deltaVsMarket).toBeNull();
  });
});
