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

describe("final report with the bot pick (owner 2026-11-25)", () => {
  it("result of the US$ 100 unit, odd at the start and money by phase", async () => {
    const { finalReport } = await import("./final-report");
    const r = finalReport({ matchId: "m", teamA: "Los Niños", teamB: "BORRACHEIROS", winner: "A", winnerSource: "oficial", score: "2–0",
      fixPeak: { score: 80, level: "alta", side: "A", reasons: [] }, totalUsd: 14000, suspicious: { A: 0, B: 0 }, elite: [],
      paper: { side: "A", stakeUsd: 10, price: 0.42, feeUsd: 0 },
      bot: { side: "A", stakeUsd: 100, price: 0.42, feeUsd: 0, priceStart: 0.35,
        phases: [{ label: "6 h antes do alerta", A: 528, B: 2, top: { A: [{ wallet: "0x1234567890abcdef", usd: 484 }], B: [] } }] } });
    expect(r.lines).toContain("🎯 Palpite do bot: US$ 100 em Los Niños a 2,38 (no início estava 2,86): ✅ ganhou +US$ 138 (+138%).");
    expect(r.lines).toContain("• 6 h antes do alerta: US$ 528 | US$ 2 · maiores: 0x1234…cdef US$ 484 | —");
    expect(r.lines.join(" ")).not.toContain("Simulação (US$ 10");
  });
});
