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
});
