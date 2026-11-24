import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  AVATARS,
  OFFENSIVE_FRAGMENTS,
  RANKS,
  RESERVED_NICKNAMES,
  arenaErrorMessage,
  rankForXp,
  validateNickname,
  XP_POLICY,
  STARTING_XP,
} from "./rules";

const sqlArray = (sql: string, name: string) =>
  [
    ...(
      new RegExp(name + "\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([^\\]]+)\\]").exec(sql)?.[1] ?? ""
    ).matchAll(/'([^']+)'/g),
  ].map((m) => m[1]);

describe("ranks v1", () => {
  it("has the 10 original ranks in ascending order", () => {
    expect(RANKS.map((r) => r.name)).toEqual([
      "Bronze",
      "Prata",
      "Ouro",
      "Platina",
      "Diamante",
      "Esmeralda",
      "Mestre",
      "Grão-Mestre",
      "Lendário",
      "Global Elite",
    ]);
    RANKS.forEach((r, i) => i && expect(r.minXp).toBeGreaterThan(RANKS[i - 1]!.minXp));
  });
  it("everyone starts at 0 XP and XP is awarded by the progression rules", () => {
    expect(STARTING_XP).toBe(0);
    expect(rankForXp(STARTING_XP).rank.id).toBe("bronze");
    expect(XP_POLICY.active).toBe(true);
  });
  it("maps thresholds and clamps invalid XP to Bronze", () => {
    expect(rankForXp(99).rank.id).toBe("bronze");
    expect(rankForXp(100).rank.id).toBe("prata");
    expect(rankForXp(6000).rank.id).toBe("global-elite");
    expect(rankForXp(6000).next).toBeNull();
    expect(rankForXp(-5).rank.id).toBe("bronze");
    expect(rankForXp(Number.NaN).rank.id).toBe("bronze");
    expect(rankForXp(50).progress).toBe(0.5);
  });
});

describe("nickname rules", () => {
  it("accepts ordinary nicknames, including words that contain short slurs", () => {
    expect(validateNickname("  FalleN_br ")).toEqual({ ok: true, value: "FalleN_br" });
    expect(validateNickname("computador").ok).toBe(true);
    expect(validateNickname("Botafogo").ok).toBe(true);
  });
  it("rejects bad length, characters, reserved and offensive names", () => {
    expect(validateNickname("ab").ok).toBe(false);
    expect(validateNickname("a".repeat(21)).ok).toBe(false);
    expect(validateNickname("joão").ok).toBe(false);
    expect(validateNickname("_lead").ok).toBe(false);
    expect(validateNickname("Ad.min").ok).toBe(false);
    expect(validateNickname("admin2026").ok).toBe(false);
    expect(validateNickname("CS2Intelligence").ok).toBe(false);
    expect(validateNickname("xcaralhox").ok).toBe(false);
  });
  it("mirrors the database trigger lists exactly", () => {
    const sql = readFileSync("drizzle/migrations/0012_arena_nickname_rules_v1_1.sql", "utf8");
    expect(sqlArray(sql, "reserved")).toEqual([...RESERVED_NICKNAMES]);
    expect(sqlArray(sql, "offensive")).toEqual([...OFFENSIVE_FRAGMENTS]);
    const table = readFileSync("drizzle/migrations/0011_arena_profiles.sql", "utf8");
    for (const a of AVATARS) expect(table).toContain("'" + a + "'");
  });
  it("translates database errors", () => {
    expect(arenaErrorMessage({ code: "23505" })).toBe("Este apelido já está em uso.");
    expect(arenaErrorMessage({ message: "arena_nickname_cooldown" })).toContain("tente de novo");
  });
});
