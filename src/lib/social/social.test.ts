import { describe, expect, it } from "vitest";
import { arenaSettledNotification, missingRelation, unreadCount } from "./notifications";
import { avatarPathFor, buildLeaderboard, communityErrorMessage, validAvatarPath, validatePostBody } from "./community";

const UID = "0b8f5c1e-3a2d-4c6b-9e7f-1a2b3c4d5e6f";

describe("notifications", () => {
  it("one per settled pick, with an internal link and team names", () => {
    const n = arenaSettledNotification({ pickId: "p1", userId: UID, outcome: "won", pickedName: "NAVI", opponentName: "Spirit" });
    expect(n).toMatchObject({ kind: "arena_won", dedupe_key: "arena:p1", link: "/meus-palpites", user_id: UID });
    expect(n.body).toContain("NAVI venceu contra Spirit");
    expect(arenaSettledNotification({ pickId: "p2", userId: UID, outcome: "void", pickedName: null, opponentName: null }).kind).toBe("arena_void");
  });
  it("counts unread and recognises a missing table", () => {
    expect(unreadCount([{ readAt: null }, { readAt: "x" }, { readAt: null }])).toBe(2);
    expect(missingRelation({ code: "PGRST205" })).toBe(true);
    expect(missingRelation({ code: "23505" })).toBe(false);
  });
});

describe("community", () => {
  it("validates post text", () => {
    expect(validatePostBody("  oi  ")).toEqual({ ok: true, value: "oi" });
    expect(validatePostBody("   ").ok).toBe(false);
    expect(validatePostBody("x".repeat(501)).ok).toBe(false);
    expect(communityErrorMessage({ message: "community_too_fast" })).toMatch(/Espere/);
  });
  it("photo paths stay inside the user's own folder", () => {
    const p = avatarPathFor(UID, "image/png", "1f2e3d4c-aaaa-bbbb-cccc-0123456789ab")!;
    expect(p).toBe(`${UID}/1f2e3d4c-aaaa-bbbb-cccc-0123456789ab.png`);
    expect(validAvatarPath(UID, p)).toBe(true);
    expect(validAvatarPath(UID, null)).toBe(true);
    expect(validAvatarPath(UID, `other/${p}`)).toBe(false);
    expect(avatarPathFor(UID, "image/gif", "abcdefgh12")).toBeNull();
  });
  it("leaderboard ranks by derived XP; nobody can store their own XP", () => {
    const profiles = [{ user_id: "a", nickname: "alpha", avatar_id: "mira" }, { user_id: "b", nickname: "beta", avatar_id: "alvo" }];
    const picks = [
      { user_id: "b", outcome: "won", odds_decimal: "2.5" }, { user_id: "b", outcome: "won", odds_decimal: null },
      { user_id: "a", outcome: "lost", odds_decimal: null },
    ];
    const l = buildLeaderboard(profiles, picks);
    expect(l.map((x) => x.nickname)).toEqual(["beta", "alpha"]);
    expect(l[0]).toMatchObject({ wins: 2, losses: 0, winRate: 1 });
    expect(l[1]!.winRate).toBe(0);
  });
});
