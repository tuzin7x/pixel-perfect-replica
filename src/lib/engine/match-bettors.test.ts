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
      ev("0xA", "m1", ["grande", "trocou_de_lado"]), ev("0xa", "m2", ["compras_altas_repetidas"]),
      ev("0xB", "m1", ["compras_altas_repetidas"]),
      ev("0xC", "m3", ["grande", "nova"]),
      ev("0xD", "m1", ["reincidente"]), ev("0xD", "m2", ["reincidente", "seguida"]),
    ], new Set(["m3"]));
    expect([...r].sort()).toEqual(["0xa", "0xc"]);
    expect(genuineSuspicion(["nova"])).toBe(false);
    // High-fix path only on the side the index pointed to.
    expect([...repeatOffenders([{ wallet: "0xE", match_id: "m9", reasons: ["compras_altas_repetidas"], side: "A" }], new Map([["m9", "B"]]))]).toEqual([]);
    expect([...repeatOffenders([{ wallet: "0xE", match_id: "m9", reasons: ["compras_altas_repetidas"], side: "B" }], new Map([["m9", "B"]]))]).toEqual(["0xe"]);
    const b = matchBettors(input([t({ wallet: "0xa", size: 10, price: 0.5 })]), K, new Set(), r).bettors[0]!;
    expect(b.tags).toContain("reincidente");
    expect(isSuspicious(b)).toBe(true);
  });

  it("flags repeated high buys (US$ 150+ in 2+ transactions) as suspicious; one order split in fills counts once", () => {
    const two = matchBettors(input([t({ wallet: "w9", size: 400, price: 0.5, txHash: "0xa" }), t({ wallet: "w9", size: 400, price: 0.5, txHash: "0xb", ts: K - 3_000_000 })]), K);
    const w9 = two.bettors.find((b) => b.wallet === "w9")!;
    expect(w9.tags).toContain("compras_altas_repetidas");
    expect(isSuspicious(w9)).toBe(true);
    const split = matchBettors(input([t({ wallet: "w8", size: 400, price: 0.5, txHash: "0xc" }), t({ wallet: "w8", size: 400, price: 0.5, txHash: "0xc" })]), K);
    expect(split.bettors.find((b) => b.wallet === "w8")!.tags).not.toContain("compras_altas_repetidas");
  });

  it("tracks entry, exit before kickoff and tags a new big wallet", () => {
    const r = matchBettors(input([t({ size: 4000 }), t({ side: "SELL", size: 4000, ts: K - 600_000 })], { w1: { firstSeenMs: K - 86_400_000, priorMatches: 0 } }), K);
    const b = r.bettors[0]!;
    expect(b.status).toBe("saiu");
    expect(b.tags).toEqual(expect.arrayContaining(["nova", "grande", "saiu_antes_do_jogo"]));
    expect(r.events.map((e) => e.kind)).toEqual(["saiu", "entrou"]);
    expect(isSuspicious(b)).toBe(true);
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
    const r = matchBettors(input([t({ wallet: "0xAbC", size: 100 })]), K, new Set(["0xabc"]));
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
