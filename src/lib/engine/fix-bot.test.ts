import { describe, expect, it } from "vitest";
import { botEntryNow, botPickText, botProfit, botScore, botScoreLine, matchPhases, moneyBetween, seriesPriceAt, type BotPickRow } from "./fix-bot";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

const H = 3_600_000;
const K = 100 * H;
const tr = (o: Partial<IntegrityTrade> & { ts: number }): IntegrityTrade => ({ id: String(o.ts) + (o.wallet ?? "w1"), wallet: "w1", conditionId: "s", side: "BUY", outcomeIndex: 0, size: 100, price: 0.6, ...o });
const input = (trades: IntegrityTrade[]): IntegrityInput => ({
  matchId: "m", teamA: "Power Rangers", teamB: "PuckChamp", kickoffMs: K,
  markets: [{ conditionId: "s", kind: "series", label: "Série", outcomeSide: ["A", "B"] }, { conditionId: "m1", kind: "map", label: "Mapa 1", outcomeSide: ["A", "B"] }],
  trades,
});

describe("bot pick fix-bot-v1 (owner 2026-11-25)", () => {
  const trades = [
    tr({ ts: K - 20 * H, price: 0.66 }), // 6 h+ before the alert: odds before
    tr({ ts: K - 9 * H, wallet: "a", size: 1000, price: 0.63 }),
    tr({ ts: K - 8 * H, wallet: "b", conditionId: "m1", size: 500, price: 0.6 }),
    tr({ ts: K - 7 * H, wallet: "c", outcomeIndex: 1, size: 10, price: 0.4 }), // small money on B
    tr({ ts: K - 6 * H, wallet: "a", size: 100, price: 0.62 }),
  ];
  const now = K - 6 * H + 1;
  it("enters one US$ 100 unit at the last price + 1¢, with the money of the 6 h before and the odds before", () => {
    const e = botEntryNow(input(trades), "A", now, ["r1", "r2", "r3", "r4"])!;
    expect(e.price).toBe(0.63);
    expect(e.stakeUsd).toBe(100);
    expect(e.feeUsd).toBeGreaterThan(0);
    expect(e.analysis.money6h.total).toBe(Math.round(630 + 300 + 4 + 62));
    expect(e.analysis.money6h.wallets).toBe(3);
    expect(e.analysis.priceBefore).toBe(0.66);
    expect(e.analysis.reasons).toEqual(["r1", "r2", "r3"]);
  });
  it("never enters above 95¢ or without a series fill", () => {
    expect(botEntryNow(input([tr({ ts: 1, price: 0.95 })]), "A", 2, [])).toBeNull();
    expect(botEntryNow(input([tr({ ts: 1, conditionId: "m1" })]), "A", 2, [])).toBeNull();
  });
  it("reads the side price from either outcome and the direction of sells", () => {
    expect(seriesPriceAt(input([tr({ ts: 1, outcomeIndex: 1, price: 0.3 })]), "A", 5)).toBeCloseTo(0.7);
    const w = moneyBetween(input([tr({ ts: 1, side: "SELL", size: 100, price: 0.5 })]), 0, 10);
    expect(w).toMatchObject({ A: 0, B: 50 });
  });
  it("alert text says what to bet and why", () => {
    const t = botPickText("Power Rangers x PuckChamp", { team: "Power Rangers", price: 0.63, stakeUsd: 100, analysis: { money6h: { total: 945, wallets: 3, sideShare: 0.98 }, priceBefore: 0.66, reasons: ["Uma carteira fez 86% do dinheiro"] } }, 72, "pre");
    expect(t.title).toBe("🎯 Palpite do bot · Power Rangers x PuckChamp");
    expect(t.detail).toContain("Entrar em Power Rangers a 1,59 (63¢) · unidade US$ 100");
    expect(t.detail).toContain("• Dinheiro nas 6 h antes: US$ 945 de 3 carteira(s), 98% em Power Rangers");
    expect(t.detail).toContain("• Odd de Power Rangers: 1,52 6 h antes → 1,59 agora");
    expect(t.detail).toContain("Índice de fix 72 (Suspeita alta) · antes do jogo");
  });
  it("phases: 6 h before the alert, alert → start, live", () => {
    const ph = matchPhases(input([...trades, tr({ ts: K + H, wallet: "d", size: 200, price: 0.7 })]), K - 6 * H, K + 2 * H);
    expect(ph.map((p) => p.label)).toEqual(["6 h antes do alerta", "Alerta → início", "Ao vivo"]);
    expect(ph[2]!.A).toBe(140);
    expect(ph[0]!.top.A[0]!.wallet).toBe("a");
  });
  it("ROI with the US$ 100 unit, hit rate vs the market's chance", () => {
    const row = (o: Partial<BotPickRow>): BotPickRow => ({ matchId: "x", match: "x", side: "A", team: "A", price: 0.5, stakeUsd: 100, feeUsd: 0, enteredAt: 0, stage: "pre", winner: "A", finished: true, analysis: null, ...o });
    const s = botScore([row({}), row({ matchId: "y", winner: "B" }), row({ matchId: "z", finished: false, winner: null })]);
    expect(s).toMatchObject({ picks: 3, settled: 2, won: 1, staked: 200, profit: 0, roi: 0, implied: 0.5, edgePp: 0 });
    expect(botProfit(row({ price: 0.8 }))).toBeCloseTo(25);
    expect(botScoreLine(s, "do dia")).toBe("🎯 Palpites do bot do dia: 3 (1 ✅ 1 ❌ · 1 em aberto) · +US$ 0 · ROI +0% (unidade US$ 100)");
  });
});
