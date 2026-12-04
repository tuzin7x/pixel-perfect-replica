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
      t({ wallet: "long", outcomeIndex: 1, size: 15_000, price: 0.1, txHash: "0xl", ts: K + 600_000 }),
    ];
    const intel = new Map([
      ["elite", { username: "sharp", pnl: 50_000, volume: 1e6, rankPnl: 100, trades: 900, joinedAt: K - 400 * day }],
      ["j1", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 5 * day }],
      ["j2", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 5 * day + 3_600_000 }],
      ["j3", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 2, joinedAt: K - 4 * day }],
    ]);
    const r = fixScore(input(trades), K + 3_600_000, { tier: "b", intel, baselineUsd: 500, teamHistory: 2, elite: new Set(["elite"]) });
    const keys = r.reasons.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["elite", "contas_juntas", "contra_placar", "volume_tier", "historico_time"]));
    expect(r.reasons.find((x) => x.key === "elite")!.text).toMatch(/sharp/);
    expect(r.reasons.find((x) => x.key === "elite")!.points).toBeLessThan(0); // v5: proven bettors lower the suspicion
    expect(r.version).toBe("fix-v10");
    // v6: accounts up to 4 months old on the money side are "contas novas", with their ages.
    const nova = r.reasons.find((x) => x.key === "carteiras_novas");
    expect(nova?.points).toBe(20);
    expect(nova?.text).toMatch(/3 conta\(s\) nova\(s\).*conta com 5 dias/);
  });
  it("v4 ignores normal live trading: small live bursts, few side switches", () => {
    const live = ["l1", "l2", "l3", "l4", "l5"].map((w, i) => t({ wallet: w, size: 600, price: 0.5, txHash: "0xl" + i, ts: K + 60_000 + i * 10_000 }));
    expect(fixScore(input(live), K + 600_000).reasons.map((x) => x.key)).not.toContain("coordenacao");
    const bigLive = ["b1", "b2", "b3"].map((w, i) => t({ wallet: w, size: 1_200, price: 0.5, txHash: "0xb" + i, ts: K + 60_000 + i * 10_000 }));
    expect(fixScore(input(bigLive), K + 600_000).reasons.find((x) => x.key === "coordenacao")?.text).toMatch(/durante o jogo/);
  });
  it("v5: money alone never passes Atenção, and the tier scales the money thresholds", () => {
    const whale = [t({ wallet: "w", size: 60_000, price: 0.5, txHash: "0x1" }), t({ wallet: "x", outcomeIndex: 1, size: 100, price: 0.5, txHash: "0x2" })];
    const low = fixScore(input(whale), K + 1, { tier: "d", baselineUsd: 1_000 });
    expect(low.reasons.map((x) => x.key)).toEqual(expect.arrayContaining(["aposta_grande", "volume_tier"]));
    expect(low.level).toBe("atencao");
    expect(low.steps!.at(-1)!.text).toMatch(/dinheiro grande sozinho não é evidência/);
    const top = fixScore(input([t({ wallet: "w", size: 6_000, price: 0.5, txHash: "0x1" })]), K + 1, { tier: "a" });
    expect(top.reasons.map((x) => x.key)).not.toContain("aposta_grande"); // US$ 3.000 is a normal bet in tier 1
  });
  it("v5: Suspeita alta needs 2 kinds of evidence (3 in tier S/1) and the report walks the same 6 steps", () => {
    const trades = [
      ...Array.from({ length: 5 }, (_, i) => t({ wallet: "open" + i, price: 0.3, size: 10, ts: K - 6 * 3_600_000 + i })),
      t({ wallet: "whale", size: 20_000, price: 0.3, txHash: "0xw", ts: K - 1_000_000 }),
      ...["c1", "c2", "c3", "c4"].map((w, i) => t({ wallet: w, size: 1_000, price: 0.32, txHash: "0x" + w, ts: K - 900_000 + i * 30_000 })),
    ];
    const low = fixScore(input(trades), K + 1, { tier: "c" });
    expect(low.level).toBe("alta");
    expect(low.steps!.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6]);
    const top = fixScore(input(trades), K + 1, { tier: "s" });
    expect(top.level).not.toBe("alta");
    expect(top.steps![5]!.text).toMatch(/precisa de 3/);
    const won = fixScore(input(trades), K + 1, { tier: "c", winner: "A" });
    expect(won.reasons.map((x) => x.key)).toContain("jogo_confirmou");
  });
  it("fix-v10: tier S/1 needs 2 kinds of evidence for Suspeita (PGL Major G2 x Legacy case)", () => {
    const day = 86_400_000;
    const trades = [
      ...Array.from({ length: 5 }, (_, i) => t({ wallet: "open" + i, price: 0.7, size: 10, ts: K - 6 * 3_600_000 + i })),
      t({ wallet: "whale", size: 22_000, price: 0.7, txHash: "0xw", ts: K - 1_000_000 }),
      ...["n1", "n2", "n3", "n4"].map((w, i) => t({ wallet: w, size: 2_000, price: 0.7, txHash: "0x" + w, ts: K - 200_000 + i * 20_000 })),
      ...Array.from({ length: 6 }, (_, i) => t({ wallet: "o" + i, outcomeIndex: 1, size: 3_000, price: 0.3, txHash: "0xo" + i, ts: K - 2 * 3_600_000 + i })),
    ];
    const intel = new Map(["whale", "n1", "n2", "n3", "n4"].map((w, i) => [w, { username: null, pnl: 100, volume: 0, rankPnl: null, trades: 400, joinedAt: K - (40 + i) * day }]));
    const top = fixScore(input(trades), K + 1, { tier: "s", intel });
    expect(top.reasons.map((x) => x.key)).toEqual(expect.arrayContaining(["carteiras_novas", "coordenacao"]));
    expect(top.level).toBe("atencao");
    expect(top.steps!.at(-1)!.text).toMatch(/"Suspeita" exige 2 tipos/);
    expect(top.steps![2]!.text).toMatch(/Maior apostador em Alpha: whale.*conta de/);
    const low = fixScore(input(trades), K + 1, { tier: "c", intel });
    expect(low.level).toBe("suspeita");
  });
  it("fix-v10: tier 2-4 money far above normal plus suspicious wallets, and the bettor profile", () => {
    const day = 86_400_000;
    const trades = [
      ...Array.from({ length: 5 }, (_, i) => t({ wallet: "open" + i, price: 0.5, size: 10, ts: K - 6 * 3_600_000 + i })),
      t({ wallet: "burner", size: 30_000, price: 0.5, txHash: "0xb", ts: K - 7_200_000 }),
      t({ wallet: "lucky", size: 6_000, price: 0.5, txHash: "0xl", ts: K - 7_100_000 }),
      t({ wallet: "other", outcomeIndex: 1, size: 2_000, price: 0.5, txHash: "0xo", ts: K - 7_000_000 }),
    ];
    const intel = new Map([
      ["burner", { username: null, pnl: 0, volume: 0, rankPnl: null, trades: 3, joinedAt: K - 6 * day }],
      ["lucky", { username: null, pnl: 40_000, volume: 0, rankPnl: null, trades: 15, joinedAt: K - 60 * day }],
    ]);
    const r = fixScore(input(trades), K + 1, { tier: "d", intel, baselineUsd: 1_000 });
    const keys = r.reasons.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["perfil_suspeito", "volume_tier", "volume_e_carteiras"]));
    expect(r.reasons.find((x) => x.key === "perfil_suspeito")!.text).toMatch(/uso único.*lucrou muito/);
    expect(r.reasons.find((x) => x.key === "volume_tier")!.points).toBe(20);
    expect(r.level).not.toBe("normal");
    // Same money from an old, active and profitable bettor lowers the suspicion.
    const pro = new Map([["burner", { username: "veterano", pnl: 90_000, volume: 5e6, rankPnl: 50, trades: 2_000, joinedAt: K - 800 * day }]]);
    const p = fixScore(input(trades), K + 1, { tier: "d", intel: pro, baselineUsd: 1_000 });
    expect(p.reasons.find((x) => x.key === "apostador_antigo")?.points).toBeLessThan(0);
    expect(p.reasons.map((x) => x.key)).not.toContain("volume_e_carteiras");
  });
  it("fix-v10: one big wallet selling and switching sides during the match", () => {
    const trades = [
      t({ wallet: "flip", size: 4_000, price: 0.5, txHash: "0x1", ts: K - 600_000 }),
      t({ wallet: "flip", side: "SELL", size: 4_000, price: 0.4, txHash: "0x2", ts: K + 1_200_000 }),
      t({ wallet: "flip", outcomeIndex: 1, size: 5_000, price: 0.6, txHash: "0x3", ts: K + 1_300_000 }),
    ];
    const r = fixScore(input(trades), K + 2_000_000, { tier: "c", winner: "B" });
    const v = r.reasons.find((x) => x.key === "virou_no_jogo");
    expect(v?.points).toBe(20);
    expect(v?.text).toMatch(/trocaram de lado no meio do jogo.*foi para Beta.*venceu/);
    const pre = [t({ wallet: "flip", size: 4_000, price: 0.5, txHash: "0x1", ts: K - 900_000 }), t({ wallet: "flip", side: "SELL", size: 4_000, price: 0.5, txHash: "0x2", ts: K - 800_000 }), t({ wallet: "flip", outcomeIndex: 1, size: 5_000, price: 0.5, txHash: "0x3", ts: K - 700_000 })];
    expect(fixScore(input(pre), K + 1, { tier: "c" }).reasons.map((x) => x.key)).not.toContain("virou_no_jogo");
  });
  it("levels", () => { expect([0, 20, 40, 60].map(fixLevel)).toEqual(["normal", "atencao", "suspeita", "alta"]); });
  it("v7: balanced opening but the pre-match money went one way (MEIA NOITE x RED case), confirmed by the result", () => {
    // Opening 55 x 45; before the match 87% of the money (US$ 1.235 x 182) on Beta; live buys at 60-97c chase the score.
    const trades = [
      ...Array.from({ length: 5 }, (_, i) => t({ wallet: "o" + i, price: 0.55, size: 2, ts: K - 8 * 3_600_000 + i })),
      ...Array.from({ length: 12 }, (_, i) => t({ wallet: "r" + i, outcomeIndex: 1, price: 0.45, size: 230, txHash: "0xr" + i, ts: K - 5 * 3_600_000 + i * 600_000 })),
      ...Array.from({ length: 4 }, (_, i) => t({ wallet: "m" + i, price: 0.55, size: 80, txHash: "0xm" + i, ts: K - 4 * 3_600_000 + i * 60_000 })),
      ...Array.from({ length: 20 }, (_, i) => t({ wallet: "l" + i, outcomeIndex: 1, price: 0.85, size: 400, txHash: "0xl" + i, ts: K + 1_800_000 + i * 60_000 })),
    ];
    const live = fixScore(input(trades), K + 3 * 3_600_000, { tier: "d" });
    const d = live.reasons.find((x) => x.key === "desequilibrio_pre");
    expect(d?.points).toBe(25);
    expect(d?.text).toMatch(/Jogo parelho na abertura \(Alpha 55% × 45% Beta\).*Beta/);
    expect(live.side).toBe("B");
    const done = fixScore(input(trades), K + 3 * 3_600_000, { tier: "d", winner: "B" });
    expect(done.reasons.map((x) => x.key)).toEqual(expect.arrayContaining(["desequilibrio_pre", "jogo_confirmou"]));
    expect(done.score).toBeGreaterThanOrEqual(40);
    expect(done.level).toBe("suspeita");
    // Same money on a match that opened 50 x 50 but was spread on both sides: nothing.
    const spread = fixScore(input([t({ wallet: "x", price: 0.5, size: 1000 }), t({ wallet: "y", outcomeIndex: 1, price: 0.5, size: 1000 })]), K + 1, "d");
    expect(spread.reasons.find((x) => x.key === "desequilibrio_pre")).toBeUndefined();
  });
});
