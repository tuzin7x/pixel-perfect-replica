import { describe, expect, it } from "vitest";
import { researchDisplayGate } from "./research-display-gate";

const rows = (n: number, p: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ matchId: `m${i}`, p: p(i), team1Won: i % 2 === 0 }));

describe("researchDisplayGate", () => {
  const elo = rows(120, () => 0.5);
  it("shows a model that beats the reference on enough paired fixtures", () => {
    const g = researchDisplayGate(rows(120, (i) => (i % 2 === 0 ? 0.65 : 0.35)), elo);
    expect(g).toMatchObject({ visible: true, n: 120 });
    expect(g.deltaLogLoss!).toBeLessThan(0);
  });
  it("hides a model that is worse, or still has too few paired fixtures", () => {
    expect(researchDisplayGate(rows(120, (i) => (i % 2 === 0 ? 0.35 : 0.65)), elo).visible).toBe(false);
    expect(researchDisplayGate(rows(99, (i) => (i % 2 === 0 ? 0.65 : 0.35)), elo)).toMatchObject({ visible: false, n: 99 });
  });
  it("pairs only fixtures both models recorded with the same outcome", () => {
    const model = rows(120, (i) => (i % 2 === 0 ? 0.65 : 0.35));
    expect(researchDisplayGate(model, elo.slice(0, 50)).n).toBe(50);
    expect(researchDisplayGate(model, elo.map((r) => ({ ...r, team1Won: !r.team1Won }))).n).toBe(0);
  });
  it("needs the paired bootstrap IC95 entirely below zero, not just a lower mean", () => {
    // Mean slightly better than Elo but noisy: the interval crosses zero, so it stays hidden.
    const noisy = rows(120, (i) => (i % 4 === 0 ? 0.95 : i % 4 === 2 ? 0.3 : 0.5));
    const g = researchDisplayGate(noisy, elo, undefined, { B: 1000 });
    expect(g.deltaLogLoss!).toBeLessThan(0);
    expect(g.interval!.lower).toBeLessThan(0);
    expect(g.interval!.upper).toBeGreaterThan(0);
    expect(g.visible).toBe(false);
  });
  it("flips reference rows with the two teams swapped instead of dropping them", () => {
    const model = rows(120, (i) => (i % 2 === 0 ? 0.65 : 0.35)).map((r) => ({ ...r, team1Id: "A", team2Id: "B" }));
    const swapped = rows(120, () => 0.4).map((r) => ({ ...r, p: 1 - 0.4, team1Won: !r.team1Won, team1Id: "B", team2Id: "A" }));
    const straight = rows(120, () => 0.4).map((r) => ({ ...r, team1Id: "A", team2Id: "B" }));
    const a = researchDisplayGate(model, swapped, undefined, { B: 500 });
    const b = researchDisplayGate(model, straight, undefined, { B: 500 });
    expect(a.n).toBe(120);
    expect(a.deltaLogLoss!).toBeCloseTo(b.deltaLogLoss!, 12);
    // a different pairing (team replaced) never pairs
    const other = straight.map((r) => ({ ...r, team2Id: "C" }));
    expect(researchDisplayGate(model, other).n).toBe(0);
  });
});
