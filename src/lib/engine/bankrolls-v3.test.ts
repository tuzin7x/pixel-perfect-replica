import { describe, expect, it } from "vitest";
import {
  BANKS, BETA_V3, bankClv, bankPnl, bankStake, bankState, bankToday, bootRatioCi, correctedP, kellyOf, v3MarketFair, v3Stake, v3Stopped,
  type BankContext, type PaperEntryLite,
} from "./bankrolls";
import { netAsk } from "./value-ledger";

// Bank manager round 2 (pre-registered in docs/agents/diario-decisoes.md before this code).
const now = Date.parse("2026-11-09T12:00:00Z");
const entry = (over: Partial<PaperEntryLite> = {}) : PaperEntryLite => ({
  entryAsk: 0.5, entryBid: 0.49, oppAsk: 0.51, oppBid: 0.5, marketFair: 0.495, askSize: 100,
  kellyStake: 0, edge: 0, source: "live_book", observedAt: "2026-11-09T11:55:00Z", wouldBet: false, ...over,
});
const ctx = (over: Partial<BankContext> = {}): BankContext => ({ now, balance: 50, open: 0, dayStaked: 0, ...over });
const synthetic = { version: "synthetic-test", coef: { info: 1 } };

describe("controlada-v3: market prior with frozen beta", () => {
  it("is active, net, and enforced by the trigger", () => {
    const b = BANKS.find((x) => x.id === "controlada-v3")!;
    expect(b).toMatchObject({ active: true, stopEnforced: true, netPnl: true });
    expect(BETA_V3.version).toBe("beta0");
    expect(Object.keys(BETA_V3.coef)).toHaveLength(0);
  });
  it("m = no-margin fair of the same book: both spreads <= 0,05 and sum of mids >= 0,98", () => {
    expect(v3MarketFair({ ask: 0.5, bid: 0.49, oppAsk: 0.51, oppBid: 0.5 })).toBeCloseTo(0.495, 12);
    expect(v3MarketFair({ ask: 0.5, bid: 0.44, oppAsk: 0.51, oppBid: 0.5 })).toBeNull();   // picked spread 0,06
    expect(v3MarketFair({ ask: 0.5, bid: 0.49, oppAsk: 0.56, oppBid: 0.5 })).toBeNull();   // other spread 0,06
    expect(v3MarketFair({ ask: 0.5, bid: 0.49, oppAsk: 0.48, oppBid: 0.47 })).toBeNull();  // sum 0,97
    expect(v3MarketFair({ ask: 0.5, bid: 0.49, oppAsk: null, oppBid: null })).toBeNull();  // one side only
  });
  it("beta0 gives p = m", () => {
    for (const m of [0.1, 0.37, 0.5, 0.81]) expect(correctedP(m)).toBeCloseTo(m, 12);
    expect(correctedP(0.5, synthetic)).toBeNull();                                        // nonzero beta needs its x
  });
  it("beta0 NEVER bets: edge net <= mid/0,98/ask - 1 < 3% on every valid book (grid)", () => {
    let books = 0;
    for (let a = 0.02; a <= 0.67; a += 0.01) for (let sp = 0; sp <= 0.05; sp += 0.01)
      for (let om = 0.3; om <= 1.0; om += 0.01) for (const osp of [0, 0.02, 0.05]) {
        const e = entry({ entryAsk: a, entryBid: a - sp, oppAsk: Math.min(0.99, om + osp / 2), oppBid: om - osp / 2, marketFair: null });
        if (v3MarketFair({ ask: e.entryAsk, bid: e.entryBid, oppAsk: e.oppAsk, oppBid: e.oppBid }) === null) continue;
        books++;
        expect(v3Stake(50, e, ctx())).toBeNull();
        expect(bankStake("controlada-v3", 50, e, ctx())).toBeNull();
      }
    expect(books).toBeGreaterThan(1000);
  });
  it("a synthetic beta > 0 bets 1/4 Kelly on the NET odd, capped at 2%", () => {
    const d = v3Stake(50, entry(), ctx(), synthetic, { info: 0.5 })!;
    expect(d).not.toBeNull();
    expect(d.betaVersion).toBe("synthetic-test");
    expect(d.p).toBeGreaterThan(0.6);
    expect(d.edgeNet).toBeCloseTo(d.p / netAsk(0.5) - 1, 12);
    expect(d.stake).toBe(1);                                                              // 2% of 50
    // Small edge: Kelly below the cap.
    const small = v3Stake(50, entry(), ctx(), synthetic, { info: 0.2 })!;
    const o = 1 / netAsk(0.5);
    expect(small.stake).toBeLessThan(1);
    expect(small.stake).toBe(Math.floor(0.25 * (small.p * o - 1) / (o - 1) * 50 * 100) / 100);
  });
  it("keeps every guard: odds, live book, freshness, same-book fair, one per fixture, 6%/day, depth", () => {
    const go = (e: PaperEntryLite, c: BankContext = ctx()) => v3Stake(50, e, c, synthetic, { info: 0.5 })?.stake ?? null;
    expect(go(entry())).toBe(1);
    expect(go(entry({ entryAsk: 0.7, entryBid: 0.69, oppAsk: 0.31, oppBid: 0.3, marketFair: 0.695 }))).toBeNull(); // odds 1,43
    expect(go(entry({ source: "odds_tick" }))).toBeNull();
    expect(go(entry({ askSize: null }))).toBeNull();
    expect(go(entry({ observedAt: "2026-11-09T11:20:00Z" }))).toBeNull();                 // 40 min old
    expect(go(entry({ marketFair: 0.52 }))).toBeNull();                                    // not the same book
    expect(go(entry(), ctx({ fixtureTaken: true }))).toBeNull();
    expect(go(entry(), ctx({ dayStaked: 2.5 }))).toBe(0.5);                                // 3,00 cap - 2,50
    expect(go(entry(), ctx({ dayStaked: 2.8 }))).toBeNull();                               // 0,20 < 0,50 minimum
    expect(go(entry({ askSize: 1.2 }))).toBe(0.6);                                         // size x ask
  });
  it("the 20% stop blocks new bets for good (max drawdown, not the current one)", () => {
    const e = entry();
    expect(v3Stake(50, e, ctx({ maxDrawdown: 0.2 }), synthetic, { info: 0.5 })).toBeNull();
    expect(v3Stake(50, e, ctx({ maxDrawdown: 0.19 }), synthetic, { info: 0.5 })).not.toBeNull();
    const s = bankState("controlada-v3", [
      { stake: 10, outcome: "lost", pnl: -10, recordedAt: "1", settledAt: "2" },
      { stake: 5, outcome: "won", pnl: 5, recordedAt: "3", settledAt: "4" },
    ]);
    expect(s.drawdown).toBeCloseTo(0.1);
    expect(v3Stopped(s)).toBe(true);
    expect(v3Stake(50, e, ctx({ maxDrawdown: s.maxDrawdown }), synthetic, { info: 0.5 })).toBeNull();
  });
  it("P&L is net of the taker fee", () => {
    expect(bankPnl("won", 10, 0.5, "controlada-v3")).toBe(Math.floor(10 * (1 / netAsk(0.5) - 1) * 100) / 100);
    expect(bankPnl("won", 10, 0.5, "controlada-v2")).toBe(10);
    expect(bankPnl("lost", 10, 0.5, "controlada-v3")).toBe(-10);
  });
});

describe("bank manager round 2: reading", () => {
  it("Kelly is read only from would_bet rows", () => {
    expect(kellyOf({ would_bet: true, kelly_stake: 0.015 })).toBe(0.015);
    expect(kellyOf({ would_bet: false, kelly_stake: 0.015 })).toBe(0);
    expect(kellyOf({ would_bet: null, kelly_stake: "0.02" })).toBe(0);
    expect(bankStake("controlada-v1", 50, { entryAsk: 0.5, kellyStake: 0.02, edge: 0.1, wouldBet: false })).toBeNull();
  });
  it("worst case: drop from the peak if every open bet loses", () => {
    const s = bankState("agressiva-v2", [
      { stake: 10, outcome: "won", pnl: 10, recordedAt: "1", settledAt: "2" },
      { stake: 12, outcome: null, pnl: null, recordedAt: "3" },
    ]);
    expect(s.worstDrawdown).toBeCloseTo(12 / 60);
  });
  it("ROI IC95 bootstraps the stake-weighted ratio, not the mean of returns", () => {
    // One big loss and many tiny wins: the ratio is negative, the unweighted mean of returns positive.
    const pnls = [-10, ...Array(9).fill(0.5)], stakes = [10, ...Array(9).fill(0.5)];
    const ci = bootRatioCi(pnls, stakes)!;
    expect(ci.lo).toBeLessThan(ci.hi);
    expect(ci.lo).toBeLessThan(0);
    expect(bootRatioCi(pnls, stakes)).toEqual(ci);                                         // fixed seed
    expect(bootRatioCi([1], [1])).toBeNull();
  });
  it("ROI point Σpnl/Σstake lies inside its IC95 (rubric criterion 3; 30 random wallets, fixed seed)", () => {
    let s = 7_123_457;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let w = 0; w < 30; w++) {
      const n = 10 + Math.floor(rnd() * 90);
      const pnls: number[] = [], stakes: number[] = [];
      for (let i = 0; i < n; i++) {
        const stake = Math.round((0.5 + rnd() * 19.5) * 100) / 100, ask = 0.3 + rnd() * 0.37;   // odds 1,49..3,33
        const r = rnd();
        stakes.push(stake);
        pnls.push(r < 0.05 ? 0 : r < 0.05 + 0.95 * ask ? Math.floor(stake * (1 / ask - 1) * 100) / 100 : -stake); // void / won / lost
      }
      const roi = pnls.reduce((a, b) => a + b, 0) / stakes.reduce((a, b) => a + b, 0);
      const ci = bootRatioCi(pnls, stakes)!;
      expect(ci.lo).toBeLessThanOrEqual(roi);
      expect(roi).toBeLessThanOrEqual(ci.hi);
    }
  });
  it("'Apostado hoje' only for banks whose daily cap is declared (D3: never the archived controlada-v1)", () => {
    expect(BANKS.filter((b) => b.dailyCap).map((b) => b.id).sort()).toEqual(["controlada-v2", "controlada-v3"]);
    expect(bankToday(BANKS.find((b) => b.id === "controlada-v1")!, 50, 1)).toBeNull();
    expect(bankToday(BANKS.find((b) => b.id === "agressiva-v2")!, 50, 10)).toBeNull();
    expect(bankToday(BANKS.find((b) => b.id === "controlada-v3")!, 48.5, 1.234)).toEqual({ staked: 1.23, cap: 2.91 });
  });
  it("a bank's own CLV: gross and net, net decides its 150 gate", () => {
    const row = (clv: number, ask = 0.5) => ({ clv, would_bet: false, outcome: "won", entry_source: "live_book", market_fair: 0.5,
      entry_ask: ask, closing_fair: ask * (1 + clv) });
    const c = bankClv([row(0.02), row(-0.01), { ...row(0.5), entry_source: "odds_tick" }]);
    expect(c.n).toBe(2);
    expect(c.mean).toBeCloseTo(0.005);
    expect(c.netMean!).toBeLessThan(c.mean!);
    expect(c.gate).toBe("amostra");
  });
});
