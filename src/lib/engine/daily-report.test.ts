import { describe, expect, it } from "vitest";
import { dailyReport, dailyRow, type DailyMatchInput } from "./daily-report";

const m = (o: Partial<DailyMatchInput>): DailyMatchInput => ({
  matchId: "m1", teamA: "HAVU", teamB: "KUUSAMO", tier: "d", tournament: "Elisa Open", format: "bo3", kickoffMs: 1000, status: "finished",
  winner: "B", score: "1–2", peak: { score: 64, level: "alta", side: "A", openA: 0.8, totalUsd: 4000, reasons: ["Uma carteira fez 86% do dinheiro"] },
  wallets: { nova: { A: 3, B: 0 }, insider: { A: 1, B: 0 }, trocou: 1 }, elite: { A: 415, B: 0 }, ...o,
});

describe("daily results report", () => {
  it("one match: money side, result, possible throwing, simulation and the why", () => {
    const r = dailyRow(m({}));
    expect(r.moneySide).toBe("A");
    expect(r.moneySideWon).toBe(false);
    expect(r.throwSuspect).toBe("B");
    expect(r.simProfit).toBe(-100);
    expect(r.why).toContain("Uma carteira fez 86% do dinheiro");
    expect(r.why).toContain("1 possível(is) insider(s) em HAVU");
  });
  it("no throwing suspect below Suspeita; a win pays stake/price - stake", () => {
    const r = dailyRow(m({ winner: "A", peak: { score: 20, level: "atencao", side: "A", openA: 0.5, totalUsd: 100, reasons: [] } }));
    expect(r.throwSuspect).toBeNull();
    expect(r.simProfit).toBe(100);
  });
  it("day totals, chart curve in match order, pending matches and a plain reading", () => {
    const rep = dailyReport([
      m({ matchId: "a", kickoffMs: 1, winner: "A" }),
      m({ matchId: "b", kickoffMs: 2 }),
      m({ matchId: "c", kickoffMs: 3, status: "live", winner: null }),
    ]);
    expect(rep.totals).toMatchObject({ matches: 2, withSide: 2, moneySideWon: 1, alerts: 2, alertHits: 1, simBets: 2, insider: 2, eliteUsd: 830 });
    expect(rep.pending).toBe(1);
    expect(rep.curve.map((c) => c.matchId)).toEqual(["a", "b"]);
    expect(rep.curve[0]!.cum).toBe(25);
    expect(rep.rows[0]!.matchId).toBe("b");
    expect(rep.opinion.join(" ")).toMatch(/venceu 1 de 2/);
    expect(rep.opinion.join(" ")).toMatch(/Amostra pequena/);
  });
});

describe("no hindsight (owner 2026-11-25)", () => {
  it("money side, alerts and simulation come from the pre-match reading, never the live peak", () => {
    const r = dailyRow(m({ winner: "B", pre: { score: 10, level: "normal", side: "B", openA: 0.6 },
      peak: { score: 80, level: "alta", side: "A", openA: 0.6, totalUsd: 1000, reasons: [] } }));
    expect(r.moneySide).toBe("B");
    expect(r.moneySideWon).toBe(true);
    expect(r.throwSuspect).toBeNull();
    expect(r.simProfit).toBeCloseTo(100 / 0.4 - 100);
    expect(dailyRow(m({ pre: null })).moneySide).toBeNull();
  });
});

describe("daily report on Telegram (owner 2026-11-25)", () => {
  it("one plain message with the day numbers and the most suspicious matches before kickoff", async () => {
    const { dailyTelegramText } = await import("./daily-report");
    const rep = dailyReport([m({ matchId: "a", kickoffMs: 1, winner: "A", pre: { score: 55, level: "suspeita", side: "A", openA: 0.5 } }), m({ matchId: "b", kickoffMs: 2, pre: { score: 10, level: "normal", side: "A", openA: 0.5 } })]);
    const t = dailyTelegramText(rep, "24/11", "https://x/relatorio");
    expect(t).toMatch(/^📊 Resultados de 24\/11 · 2 jogos/);
    expect(t).toMatch(/venceu 1 de 2/);
    expect(t).toMatch(/✅ HAVU x KUUSAMO · índice 55 · dinheiro em HAVU/);
    expect(t).toMatch(/🔗 https:\/\/x\/relatorio$/);
  });
});
