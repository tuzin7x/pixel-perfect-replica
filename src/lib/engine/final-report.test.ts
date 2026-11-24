import { describe, expect, it } from "vitest";
import { finalReport, type FinalReportInput } from "./final-report";

const base: FinalReportInput = {
  matchId: "m", teamA: "FLXRE", teamB: "AXE", winner: "B", winnerSource: "oficial", score: "0–2",
  fixPeak: { score: 72, level: "alta", side: "B", reasons: ["31 carteiras trocaram de lado"] }, totalUsd: 56000,
  suspicious: { A: 4, B: 9 }, elite: [{ username: "JabJabich", side: "B", usd: 934 }],
  paper: { side: "B", stakeUsd: 10, price: 0.5, feeUsd: 0.25 },
};

describe("final report", () => {
  it("high suspicion that pointed to the winner", () => {
    const r = finalReport(base);
    expect(r.indexHit).toBe(true);
    expect(r.priority).toBe(2);
    expect(r.headline).toMatch(/Suspeita alta \(72\/100\) · lado apontado venceu/);
    expect(r.lines.join("\n")).toMatch(/AXE venceu \(0–2\)[\s\S]*9 no lado vencedor[\s\S]*JabJabich[\s\S]*ganhou US\$ 10/);
  });
  it("quiet game is informative only and never claims a hit", () => {
    const r = finalReport({ ...base, fixPeak: { score: 12, level: "normal", side: "B", reasons: [] }, suspicious: { A: 0, B: 0 }, elite: [], paper: null });
    expect(r).toMatchObject({ indexHit: null, priority: 3 });
    expect(r.headline).toMatch(/Sem suspeita relevante/);
  });
  it("Polymarket winner is labelled until the official result closes", () => {
    const r = finalReport({ ...base, winnerSource: "polymarket" });
    expect(r.lines[0]).toMatch(/pela Polymarket/);
  });
});
