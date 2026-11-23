import { describe, expect, it } from "vitest";
import { fixLevel, fixScore } from "./fix-score";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

let n = 0;
const K = 10_000_000;
const t = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "w1", conditionId: "s", side: "BUY", outcomeIndex: 0, size: 100, price: 0.3, ts: K - 3_600_000, ...p });
const input = (trades: IntegrityTrade[], walletHistory = {}): IntegrityInput => ({ matchId: "m", teamA: "Alpha", teamB: "Beta", kickoffMs: K, trades, walletHistory,
  markets: [{ conditionId: "s", kind: "series", label: "Série (ML)", outcomeSide: ["A", "B"] }, { conditionId: "m1", kind: "map", mapNumber: 1, label: "Mapa 1", outcomeSide: ["A", "B"] }] });

describe("fix score v2", () => {
  it("quiet, balanced market = normal, no reasons", () => {
    const r = fixScore(input([t({ wallet: "a", price: 0.5 }), t({ wallet: "b", outcomeIndex: 1, price: 0.5 })]), K + 1);
    expect(r).toMatchObject({ score: 0, level: "normal" });
  });
  it("underdog money + big single bet + coordinated wallets adds up to high suspicion, with reasons", () => {
    const trades = [
      ...Array.from({ length: 5 }, (_, i) => t({ wallet: "open" + i, price: 0.3, size: 10, ts: K - 6 * 3_600_000 + i })),
      t({ wallet: "whale", size: 20_000, price: 0.3, txHash: "0xw", ts: K - 1_000_000 }),
      ...["c1", "c2", "c3", "c4"].map((w, i) => t({ wallet: w, size: 1_000, price: 0.32, txHash: "0x" + w, ts: K - 900_000 + i * 30_000 })),
    ];
    const r = fixScore(input(trades), K + 1, "d");
    expect(r.side).toBe("A");
    expect(r.reasons.map((x) => x.key)).toEqual(expect.arrayContaining(["azarao", "aposta_grande", "coordenacao"]));
    expect(r.score).toBeGreaterThanOrEqual(60);
    expect(r.level).toBe("alta");
    expect(r.reasons[0]!.text).toMatch(/Alpha|carteira/);
  });
  it("ignores settlement trades at 97¢+", () => {
    const r = fixScore(input([t({ wallet: "late", size: 50_000, price: 0.99, txHash: "0xz" })]), K + 1);
    expect(r.score).toBe(0);
  });
  it("flags several wallets switching sides", () => {
    const trades = ["s1", "s2", "s3", "s4", "s5"].flatMap((w, i) => [
      t({ wallet: w, outcomeIndex: 1, price: 0.5, size: 400, txHash: "0xa" + i, ts: K - 7_000_000 }),
      t({ wallet: w, side: "SELL", outcomeIndex: 1, price: 0.5, size: 400, txHash: "0xb" + i, ts: K - 6_000_000 }),
      t({ wallet: w, outcomeIndex: 0, price: 0.5, size: 400, txHash: "0xc" + i, ts: K - 5_000_000 }),
    ]);
    const r = fixScore(input(trades), K + 1);
    expect(r.reasons.find((x) => x.key === "trocaram_de_lado")?.text).toMatch(/5 carteiras \(100% .*\) trocaram de lado, a maioria para Alpha/);
  });
  it("v3 signals: elite wallet, accounts created together, bet against the live score, tier baseline, team history", () => {
    const day = 86_400_000;
    const trades = [
      t({ wallet: "elite", size: 12_000, price: 0.5, txHash: "0xe", ts: K - 3_600_000 }),
      ...["j1", "j2", "j3"].map((w, i) => t({ wallet: w, size: 400, price: 0.5, txHash: "0xj" + i, ts: K - 3_000_000 - i * 600_000 })),
      t({ wallet: "long", outcomeIndex: 1, size: 5_000, price: 0.1, txHash: "0xl", ts: K + 600_000 }),
    ];
    const intel = new Map([
      ["elite", { username: "sharp", pnl: 50_000, volume: 1e6, rankPnl: 100, trades: 900, joinedAt: K - 400 * day }],
      ["j1", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 5 * day }],
      ["j2", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 5 * day + 3_600_000 }],
      ["j3", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 4 * day }],
    ]);
    const r = fixScore(input(trades), K + 3_600_000, { tier: "b", intel, baselineUsd: 500, teamHistory: 2 });
    const keys = r.reasons.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["elite", "contas_juntas", "contra_placar", "volume_tier", "historico_time"]));
    expect(r.reasons.find((x) => x.key === "elite")!.text).toMatch(/sharp/);
    expect(r.version).toBe("fix-v4");
  });
  it("v4 ignores normal live trading: small live bursts, few side switches", () => {
    const live = ["l1", "l2", "l3", "l4", "l5"].map((w, i) => t({ wallet: w, size: 600, price: 0.5, txHash: "0xl" + i, ts: K + 60_000 + i * 10_000 }));
    expect(fixScore(input(live), K + 600_000).reasons.map((x) => x.key)).not.toContain("coordenacao");
    const bigLive = ["b1", "b2", "b3"].map((w, i) => t({ wallet: w, size: 1_200, price: 0.5, txHash: "0xb" + i, ts: K + 60_000 + i * 10_000 }));
    expect(fixScore(input(bigLive), K + 600_000).reasons.find((x) => x.key === "coordenacao")?.text).toMatch(/durante o jogo/);
  });
  it("levels", () => { expect([0, 20, 40, 60].map(fixLevel)).toEqual(["normal", "atencao", "suspeita", "alta"]); });
});
