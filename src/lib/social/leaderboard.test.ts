import { describe, it, expect } from "vitest";
import { leaderboardEntry, sortLeaderboard } from "./leaderboard";
const p = (o: string, odds: number | null, at: string) => ({ outcome: o, odds, at });
describe("leaderboard", () => {
  const bot = leaderboardEntry({ id: "bot", nickname: "7x Bot", avatarId: "bot", isBot: true },
    [p("won", null, "2026-11-01"), p("won", 1.5, "2026-11-02"), p("lost", null, "2026-11-03"), p("won", 3, "2026-11-04"), p("abstained", null, "2026-11-05")]);
  it("scores with arena rules and tracks record, units, streak and form", () => {
    expect(bot).toMatchObject({ wins: 3, losses: 1, xp: 40 + 30 + 5 + 60, streak: 1, form: ["W", "W", "L", "W"], units: 2.5 });
    expect(bot.winRate).toBe(0.75);
  });
  it("filters by period", () => {
    const recent = leaderboardEntry({ id: "u", nickname: "u", avatarId: "mira" }, [p("won", 2, "2026-10-01"), p("lost", 2, "2026-11-04")], Date.parse("2026-11-01"));
    expect(recent).toMatchObject({ wins: 0, losses: 1 });
  });
  it("win-rate sort puts entries with too few picks last", () => {
    const few = leaderboardEntry({ id: "f", nickname: "few", avatarId: "mira" }, [p("won", 2, "2026-11-01")]);
    const many = leaderboardEntry({ id: "m", nickname: "many", avatarId: "mira" }, Array.from({ length: 6 }, (_, i) => p(i < 4 ? "won" : "lost", 2, "2026-11-0" + (i + 1))));
    expect(sortLeaderboard([few, many], "winrate").map(e => e.id)).toEqual(["m", "f"]);
  });
  it("patente sort puts the owner first, then higher tiers", () => {
    const pick = (o: string) => ({ outcome: o, odds: 2, at: "2026-11-01T00:00:00Z" });
    const low = leaderboardEntry({ id: "l", nickname: "l", avatarId: "mira" }, [pick("won")]);
    const high = leaderboardEntry({ id: "h", nickname: "h", avatarId: "mira" }, Array.from({ length: 40 }, () => pick("won")));
    const own = { ...leaderboardEntry({ id: "o", nickname: "o", avatarId: "mira" }, [pick("lost")]), isOwner: true };
    expect(sortLeaderboard([low, own, high], "rank").map(e => e.id)).toEqual(["o", "h", "l"]);
  });
});

describe("profit never assumes an odd (owner, 2026-11-11)", () => {
  it("counts only picks with a recorded odd in Lucro, and every decided pick in WinRate", async () => {
    const { leaderboardEntry } = await import("./leaderboard");
    const e = leaderboardEntry({ id: "u", nickname: "u", avatarId: "a" }, [
      { outcome: "won", odds: null, at: "2026-11-01T10:00:00Z" },
      { outcome: "won", odds: 1.5, at: "2026-11-02T10:00:00Z" },
      { outcome: "lost", odds: 2.4, at: "2026-11-03T10:00:00Z" },
      { outcome: "lost", odds: null, at: "2026-11-04T10:00:00Z" },
    ]);
    expect([e.wins, e.losses]).toEqual([2, 2]);
    expect(e.units).toBe(-0.5); // +0.5 and -1; the two picks without an odd add nothing
    expect(e.roi).toBe(-0.25);
  });
});
