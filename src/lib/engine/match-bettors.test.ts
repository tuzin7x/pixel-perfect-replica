import { describe, expect, it } from "vitest";
import { accountAge, genuineSuspicion, isSuspicious, matchBettors, repeatOffenders } from "./match-bettors";
import type { IntegrityInput, IntegrityTrade } from "./match-integrity";

const K = Date.parse("2026-11-23T20:00:00Z");
const S = "0x" + "1".repeat(64);
let n = 0;
const t = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: String(n++), wallet: "w1", conditionId: S, side: "BUY", outcomeIndex: 0, size: 1000, price: 0.5, ts: K - 3_600_000, ...p });
const input = (trades: IntegrityTrade[], walletHistory = {}): IntegrityInput => ({
  matchId: "m", teamA: "A", teamB: "B", kickoffMs: K, trades, walletHistory,
  markets: [{ conditionId: S, kind: "series", label: "Série", outcomeSide: ["A", "B"] }],
});

describe("matchBettors", () => {
  it("repeat offenders: genuine suspicion in 2+ matches or 1 high-fix match; 'reincidente' alone never feeds itself", () => {
    const ev = (wallet: string, match_id: string, reasons: string[]) => ({ wallet, match_id, reasons });
    const r = repeatOffenders([
      ev("0xA", "m1", ["insider"]), ev("0xa", "m2", ["marcada"]),
      ev("0xF", "m1", ["grande", "trocou_de_lado"]), ev("0xf", "m2", ["grande", "nova"]),
      ev("0xB", "m1", ["compras_altas_repetidas"]),
      ev("0xC", "m3", ["insider"]),
      ev("0xD", "m1", ["reincidente"]), ev("0xD", "m2", ["reincidente", "seguida"]),
    ], new Set(["m3"]));
    expect([...r].sort()).toEqual(["0xa", "0xc"]);
    expect(genuineSuspicion(["nova"])).toBe(false);
    // High-fix path only on the side the index pointed to.
    expect([...repeatOffenders([{ wallet: "0xE", match_id: "m9", reasons: ["marcada"], side: "A" }], new Map([["m9", "B"]]))]).toEqual([]);
    expect([...repeatOffenders([{ wallet: "0xE", match_id: "m9", reasons: ["marcada"], side: "B" }], new Map([["m9", "B"]]))]).toEqual(["0xe"]);
    const b = matchBettors(input([t({ wallet: "0xa", size: 400, price: 0.5 })]), K, new Set(), r).bettors[0]!;
    expect(b.tags).toContain("reincidente");
    expect(isSuspicious(b)).toBe(true);
    // 2026-11-25: big money with a side switch or a new account is a weak signal, never suspicion on its own.
    expect(genuineSuspicion(["grande", "trocou_de_lado"])).toBe(false);
  });

  it("the 'compras altas repetidas' classification is gone and wallets under US$ 100 are ignored (owner 2026-11-25)", () => {
    const r = matchBettors(input([t({ wallet: "w9", size: 400, price: 0.5, txHash: "0xa" }), t({ wallet: "w9", size: 400, price: 0.5, txHash: "0xb", ts: K - 3_000_000 }),
      t({ wallet: "tiny", size: 100, price: 0.5 })]), K);
    const w9 = r.bettors.find((b) => b.wallet === "w9")!;
    expect(w9.tags).not.toContain("compras_altas_repetidas" as never);
    expect(isSuspicious(w9)).toBe(false);
    expect(r.bettors.some((b) => b.wallet === "tiny")).toBe(false);
    expect(r.events.some((e) => e.wallet === "tiny")).toBe(false);
    expect(genuineSuspicion(["compras_altas_repetidas"])).toBe(false);
  });

  it("tracks entry, exit before kickoff and tags a new big wallet", () => {
    const r = matchBettors(input([t({ size: 4000 }), t({ side: "SELL", size: 4000, ts: K - 600_000 })], { w1: { firstSeenMs: K - 86_400_000, priorMatches: 0 } }), K);
    const b = r.bettors[0]!;
    expect(b.status).toBe("saiu");
    expect(b.tags).toEqual(expect.arrayContaining(["nova", "grande", "saiu_antes_do_jogo"]));
    expect(r.events.map((e) => e.kind)).toEqual(["saiu", "entrou"]);
    // Weak signals only (owner 2026-11-25): recorded, not a suspicion.
    expect(isSuspicious(b)).toBe(false);
  });
  it("detects a side switch and money against the flow", () => {
    const r = matchBettors(input([
      t({ wallet: "big", size: 10000 }), // 5000 toward A (leader)
      t({ wallet: "w2", outcomeIndex: 0, size: 600 }), // w2 buys A (300)
      t({ wallet: "w2", outcomeIndex: 0, side: "SELL", size: 600, ts: K - 3_000_000 }), // exits A
      t({ wallet: "w2", outcomeIndex: 1, size: 3000, ts: K - 2_000_000 }), // then 1500 on B
    ]), K);
    const w2 = r.bettors.find((b) => b.wallet === "w2")!;
    expect(r.leader).toBe("A");
    expect(w2.holding).toBe("B");
    expect(w2.tags).toContain("contra_o_fluxo");
    expect(r.events.some((e) => e.wallet === "w2" && e.kind === "entrou")).toBe(true);
  });
  it("marks wallets from the suspicious list", () => {
    const r = matchBettors(input([t({ wallet: "0xAbC", size: 400 })]), K, new Set(["0xabc"]));
    expect(r.bettors[0]!.tags).toContain("marcada");
    expect(isSuspicious(r.bettors[0]!)).toBe(true);
  });
});

describe("real account age (owner 2026-11-24)", () => {
  const D = 86_400_000;
  it("a Polymarket account up to 4 months old is 'nova', older is not; the 7x first-seen no longer decides it", () => {
    const trades = [t({ wallet: "0xnew", size: 400 }), t({ wallet: "0xold", size: 400 }), t({ wallet: "0xunk", size: 400 })];
    const r = matchBettors({ ...input(trades, { "0xunk": { firstSeenMs: K - D, priorMatches: 0 } }), walletJoined: { "0xnew": K - 30 * D, "0xold": K - 400 * D } }, K).bettors;
    const by = (w: string) => r.find((b) => b.wallet === w)!;
    expect(by("0xnew").tags).toContain("nova");
    expect(by("0xnew").joinedAt).toBe(K - 30 * D);
    expect(by("0xold").tags).not.toContain("nova");
    expect(by("0xunk").tags).not.toContain("nova");
    expect(by("0xunk").joinedAt).toBeNull();
  });
  it("an account created today or yesterday counts and its age is written in pt-BR", () => {
    const r = matchBettors({ ...input([t({ wallet: "0xa" })]), walletJoined: { "0xa": K - 3_600_000 } }, K).bettors[0]!;
    expect(r.tags).toContain("nova");
    expect(accountAge(K - 3_600_000, K)).toBe("hoje");
    expect(accountAge(K - D - 1, K)).toBe("1 dia");
    expect(accountAge(K - 12 * D, K)).toBe("12 dias");
    expect(accountAge(K - 100 * D, K)).toBe("3 meses");
    expect(accountAge(K - 800 * D, K)).toBe("2 anos");
  });
});

describe("insider rule (owner 2026-11-25): only 3+ independent strong signals", () => {
  const K2 = Date.parse("2026-11-25T20:00:00Z");
  const S2 = "0x" + "2".repeat(64), M2 = "0x" + "3".repeat(64);
  let k = 0;
  const tr = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: "i" + k++, wallet: "w", conditionId: M2, side: "BUY", outcomeIndex: 0, size: 1000, price: 0.4, ts: K2 - 30 * 60_000, ...p });
  const base = (trades: IntegrityTrade[], tier: string | null, prior = 1): IntegrityInput => ({
    matchId: "m", teamA: "A", teamB: "B", kickoffMs: K2, trades, tier,
    walletHistory: Object.fromEntries([...new Set(trades.map((t) => t.wallet))].map((w) => [w, { firstSeenMs: K2 - 86_400_000, priorMatches: prior }])),
    markets: [{ conditionId: S2, kind: "series", label: "Série", outcomeSide: ["A", "B"] }, { conditionId: M2, kind: "map", mapNumber: 1, label: "Mapa 1", outcomeSide: ["A", "B"] }],
  });
  it("a niche map bet, coordinated and before the move, from a wallet with few markets is a possible insider", () => {
    const trades = [
      tr({ wallet: "ins", size: 3000, price: 0.4, ts: K2 - 40 * 60_000 }),
      tr({ wallet: "c1", size: 1500, price: 0.41, ts: K2 - 38 * 60_000 }), tr({ wallet: "c2", size: 1800, price: 0.42, ts: K2 - 35 * 60_000 }),
      tr({ wallet: "late", size: 300, price: 0.5, ts: K2 - 5 * 60_000 }),
    ];
    const r = matchBettors(base(trades, "d"), K2);
    const ins = r.bettors.find((b) => b.wallet === "ins")!;
    expect(ins.tags).toEqual(expect.arrayContaining(["nicho", "timing", "coordenada", "mercado_especifico", "insider"]));
    expect(isSuspicious(ins)).toBe(true);
  });
  it("the same big bet in a tier S series by a wallet with a long history is not suspicious", () => {
    const trades = [tr({ wallet: "pro", conditionId: S2, size: 20_000, price: 0.4, ts: K2 - 40 * 60_000 }), tr({ wallet: "x", conditionId: S2, size: 200, price: 0.5, ts: K2 - 5 * 60_000 })];
    const pro = matchBettors(base(trades, "s", 40), K2).bettors.find((b) => b.wallet === "pro")!;
    expect(pro.tags).not.toContain("insider");
    expect(isSuspicious(pro)).toBe(false);
  });
});

describe("elite list as the reference (owner 2026-11-25)", () => {
  const K3 = Date.parse("2026-11-26T20:00:00Z");
  const S3 = "0x" + "4".repeat(64);
  let q = 0;
  const tr = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: "e" + q++, wallet: "w", conditionId: S3, side: "BUY", outcomeIndex: 0, size: 1000, price: 0.5, ts: K3 - 60 * 60_000, ...p });
  const inp = (trades: IntegrityTrade[], extra: Partial<IntegrityInput>): IntegrityInput => ({ matchId: "m", teamA: "A", teamB: "B", kickoffMs: K3, trades,
    tier: "a", markets: [{ conditionId: S3, kind: "series", label: "Série", outcomeSide: ["A", "B"] }], ...extra });
  it("following an elite within 10 min and betting like the elite are strong signals; the elite itself is not tagged", () => {
    const trades = [tr({ wallet: "0xelite", size: 2000, ts: K3 - 60 * 60_000 }), tr({ wallet: "0xf", size: 800, ts: K3 - 55 * 60_000 }), tr({ wallet: "0xlate", size: 800, ts: K3 - 20 * 60_000 })];
    const r = matchBettors(inp(trades, { elite: ["0xELITE"], eliteLike: { "0xf": 82, "0xlate": 50 } }), K3);
    const by = (w: string) => r.bettors.find((b) => b.wallet === w)!;
    expect(by("0xf").tags).toEqual(expect.arrayContaining(["com_elite", "perfil_elite"]));
    expect(by("0xlate").tags).not.toContain("com_elite");
    expect(by("0xlate").tags).not.toContain("perfil_elite");
    expect(by("0xelite").tags).not.toContain("com_elite");
    // Two families are not enough for "insider".
    expect(by("0xf").tags).not.toContain("insider");
  });
});

describe("fix-v9 (owner 2026-11-25): no insider from a crowd", () => {
  const K4 = Date.parse("2026-11-27T20:00:00Z");
  const S4 = "0x" + "5".repeat(64);
  let q = 0;
  const tr = (p: Partial<IntegrityTrade>): IntegrityTrade => ({ id: "v" + q++, wallet: "w", conditionId: S4, side: "BUY", outcomeIndex: 0, size: 1000, price: 0.5, ts: K4 - 30 * 60_000, ...p });
  it("12 wallets buying the favourite in the same 10 minutes are a crowd, not a coordinated group", () => {
    const trades = Array.from({ length: 12 }, (_, i) => tr({ wallet: "c" + i, ts: K4 - 30 * 60_000 + i * 20_000 }));
    const r = matchBettors({ matchId: "m", teamA: "A", teamB: "B", kickoffMs: K4, trades, tier: "s", markets: [{ conditionId: S4, kind: "series", label: "Série", outcomeSide: ["A", "B"] }] }, K4);
    expect(r.bettors.some((b) => b.tags.includes("coordenada"))).toBe(false);
    expect(r.bettors.some((b) => b.tags.includes("insider"))).toBe(false);
  });
});
