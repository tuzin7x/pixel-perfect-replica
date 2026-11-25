import { describe, expect, it } from "vitest";
import { botEntryNow, botPickText, botProfit, botScore, botScoreLine, matchPhases, moneyBetween, outcomeWhy, seriesPriceAt, whoEntered, type BotPickRow } from "./fix-bot";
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
    expect(e.stakeUsd).toBe(50);
    expect(e.feeUsd).toBeGreaterThan(0);
    expect(e.analysis.money6h.total).toBe(Math.round(630 + 300 + 4 + 62));
    expect(e.analysis.money6h.wallets).toBe(3);
    expect(e.analysis.priceBefore).toBe(0.66);
    expect(e.analysis.reasons).toEqual(["r1", "r2", "r3"]);
  });
  it("never enters without a series fill", () => {
    expect(botEntryNow(input([tr({ ts: 1, conditionId: "m1" })]), "A", 2, [])).toBeNull();
  });
  it("reads the side price from either outcome and the direction of sells", () => {
    expect(seriesPriceAt(input([tr({ ts: 1, outcomeIndex: 1, price: 0.3 })]), "A", 5)).toBeCloseTo(0.7);
    const w = moneyBetween(input([tr({ ts: 1, side: "SELL", size: 100, price: 0.5 })]), 0, 10);
    expect(w).toMatchObject({ A: 0, B: 50 });
  });
  it("alert text is short: team, odd, money, odds move, index, unit", () => {
    const t = botPickText("Power Rangers x PuckChamp", { team: "Power Rangers", price: 0.63, stakeUsd: 100, analysis: { money6h: { total: 945, wallets: 3, sideShare: 0.98 }, priceBefore: 0.66, reasons: ["Uma carteira fez 86% do dinheiro"] } }, 72, "live", "mapa 2 (1–0)");
    expect(t.title).toBe("🎯 BETAR: Power Rangers @ 1,59");
    expect(t.detail).toBe("Power Rangers x PuckChamp · 🔴 ao vivo · mapa 2 (1–0)\n\n💰 US$ 945 em 6 h · 98% em Power Rangers\n📈 Odd 1,52 → 1,59\n🚨 Índice 72 · Suspeita alta\n🎯 Entrada US$ 100 · banca de US$ 100 no jogo");
  });
  it("no entry below odd 1,30 (a decided match)", () => {
    expect(botEntryNow(input([tr({ ts: 1, price: 0.8 })]), "A", 2, [])).toBeNull();
    expect(botEntryNow(input([tr({ ts: 1, price: 0.76 })]), "A", 2, [])!.price).toBe(0.77);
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
    expect(botScoreLine(s, "do dia")).toBe("🎯 Palpites do bot do dia: 3 (1 ✅ 1 ❌ · 1 em aberto) · +US$ 0 · ROI +0% (banca US$ 100 por jogo)");
  });
});

describe("who entered and why it won or lost (owner 2026-11-25)", () => {
  const K = 100 * 3_600_000, H = 3_600_000;
  const base = (trades: IntegrityTrade[]): IntegrityInput => ({ ...input(trades), kickoffMs: K, walletJoined: { n: K - 10 * 86_400_000, o: K - 400 * 86_400_000 } });
  it("elite first, then new accounts, then the biggest; below US$ 100 ignored", () => {
    const w = whoEntered(base([
      tr({ ts: K - 2 * H, wallet: "o", size: 5000, price: 0.5 }),
      tr({ ts: K - 2 * H, wallet: "n", size: 1000, price: 0.5 }),
      tr({ ts: K - 2 * H, wallet: "0xelite", size: 400, price: 0.5 }),
      tr({ ts: K - 2 * H, wallet: "tiny", size: 10, price: 0.5 }),
    ]), "A", K - H, new Map([["0xelite", "RN01"]]));
    expect(w.map((x) => [x.name, x.kind, x.usd])).toEqual([["RN01", "elite", 200], ["n…n", "nova", 500], ["o…o", "grande", 2500]]);
  });
  it("loss: live money against, switches and early sells", () => {
    const why = outcomeWhy(base([
      tr({ ts: K - 2 * H, wallet: "a", size: 1000, price: 0.5 }),
      tr({ ts: K - 2 * H, wallet: "b", size: 1000, price: 0.5 }),
      tr({ ts: K + H, wallet: "a", outcomeIndex: 1, size: 3000, price: 0.6 }), // a bought B live
      tr({ ts: K + H, wallet: "b", outcomeIndex: 1, side: "SELL", size: 500, price: 0.4 }), // b sold... direction B? SELL of outcome 1 = A
    ]), "A", K - H, K + 3 * H, false);
    expect(why[0]).toMatch(/^Ao vivo o dinheiro foi contra: US\$ 1\.800 em PuckChamp/);
    expect(why).toContain("1 carteira(s) do alerta trocaram de lado para PuckChamp.");
  });
});

describe("position with moves (owner 2026-11-25: entry US$ 50, reinforcement US$ 50, sale)", () => {
  const r = { side: "A" as const, price: 0.5, stakeUsd: 50, feeUsd: 0, winner: "A" as const, finished: true };
  it("reinforced and won: every share pays US$ 1", () => {
    expect(botProfit({ ...r, moves: [{ kind: "reforco", usd: 50, price: 0.4, shares: 125, feeUsd: 0, at: 0 }] })).toBeCloseTo(100 + 125 - 100);
  });
  it("sold: proceeds minus cost, whatever the winner", () => {
    expect(botProfit({ ...r, winner: "B", moves: [{ kind: "venda", usd: 30, price: 0.3, shares: 100, feeUsd: 0, at: 0 }] })).toBeCloseTo(-20);
    expect(botProfit({ ...r, finished: false, winner: null, moves: [{ kind: "venda", usd: 30, price: 0.3, shares: 100, feeUsd: 0, at: 0 }] })).toBeCloseTo(-20);
  });
});
