import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  coinBalance,
  levelForXp,
  payoutCoins,
  progressionFor,
  rankForLevel,
  xpForLevel,
  xpForPick,
} from "./progression";

describe("XP rises with the odd of a correct pick", () => {
  it("win = 20 × odd, capped at odd 10; loss 5; void/pending 0", () => {
    expect(xpForPick({ outcome: "won", odds: 1.5 })).toBe(30);
    expect(xpForPick({ outcome: "won", odds: 4 })).toBe(80);
    expect(xpForPick({ outcome: "won", odds: 25 })).toBe(200);
    expect(xpForPick({ outcome: "won", odds: null })).toBe(40);
    expect(xpForPick({ outcome: "lost", odds: 3 })).toBe(5);
    expect(xpForPick({ outcome: "void", odds: 3 })).toBe(0);
    expect(xpForPick({ outcome: "pending", odds: 3 })).toBe(0);
  });
});

describe("levels: 100 XP to level 2, +25 XP per further level", () => {
  it("cumulative thresholds", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(225);
    expect(levelForXp(99).level).toBe(1);
    expect(levelForXp(100).level).toBe(2);
    expect(levelForXp(225)).toMatchObject({ level: 3, into: 0, need: 150 });
  });
});

describe("ranks", () => {
  it("no rank before the first settled pick, then Bronze from level 1", () => {
    expect(rankForLevel(1, 0).rank.id).toBe("unranked");
    expect(rankForLevel(1, 1).rank.id).toBe("bronze");
    expect(rankForLevel(4, 5).rank.id).toBe("prata");
    expect(rankForLevel(45, 99).rank.id).toBe("global-elite");
    expect(progressionFor([]).rank.name).toBe("Sem rank");
  });
});

describe("Coins mirror arena_coin_balance()", () => {
  it("50 initial + 5 per daily claim; stake debited; win pays stake × odd; void refunds", () => {
    expect(coinBalance([], 0)).toBe(50);
    expect(coinBalance([], 2)).toBe(60);
    expect(coinBalance([], 0, 5000)).toBe(5050);
    expect(coinBalance([{ outcome: "pending", odds: null, stakeCoins: 10 }], 0)).toBe(40);
    expect(coinBalance([{ outcome: "won", odds: 2.5, stakeCoins: 10 }], 0)).toBe(65);
    expect(coinBalance([{ outcome: "won", odds: null, stakeCoins: 10 }], 0)).toBe(60);
    expect(coinBalance([{ outcome: "lost", odds: 1.5, stakeCoins: 25 }], 0)).toBe(25);
    expect(payoutCoins({ outcome: "void", odds: 3, stakeCoins: 25 })).toBe(25);
  });
  it("daily claim writes must remain RPC-only, never direct client DML", () => {
    const hardening = readFileSync("drizzle/migrations/0020_coin_claims_least_privilege.sql", "utf8");
    const initial = readFileSync("drizzle/migrations/0016_arena_coins_xp.sql", "utf8");
    expect(hardening).toMatch(/REVOKE ALL ON TABLE public\.arena_coin_claims FROM PUBLIC, anon, authenticated/);
    expect(hardening).toMatch(/GRANT SELECT ON TABLE public\.arena_coin_claims TO authenticated/);
    expect(hardening).toMatch(/GRANT ALL ON TABLE public\.arena_coin_claims TO service_role/);
    expect(initial).toMatch(/CREATE OR REPLACE FUNCTION public\.claim_daily_coins\(\)/);
    expect(initial).toMatch(/SECURITY DEFINER/);
    expect(initial).toMatch(/CONSTRAINT arena_coin_claims_once_per_day UNIQUE \(user_id, claim_day\)/);
  });
  it("SQL uses the same constants", () => {
    const sql = readFileSync("drizzle/migrations/0016_arena_coins_xp.sql", "utf8");
    expect(sql).toContain("SELECT 50");
    expect(sql).toContain("COALESCE(odds_decimal, 2.0)");
    expect(sql).toContain("stake_coins IN (5,10,25,50,100)");
    expect(sql).toMatch(/trusted AND NEW\.odds_decimal IS NOT NULL/);
  });
});
