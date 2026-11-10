import { describe, expect, it } from "vitest";
import { freeStatsBudget, freeVetoDailyBudget, freeVetoDue, parseCitoVeto, vetoAcceptance, type LinkedFixture } from "./cito-pro";

const now = Date.parse("2026-11-10T16:00:00Z");
const fx = (minToKickoff: number, status = "upcoming"): LinkedFixture =>
  ({ matchId: "m", citoId: "cs2-match-1", at: now + minToKickoff * 60_000, status, team1Id: "a", team2Id: "b" });

describe("freeVetoDue (free plan: at most two requests per fixture)", () => {
  it("first request only 12 to 2 minutes before kickoff", () => {
    expect(freeVetoDue(fx(13), now, false, 0)).toBe(false);
    expect(freeVetoDue(fx(12), now, false, 0)).toBe(true);
    expect(freeVetoDue(fx(2), now, false, 0)).toBe(true);
    expect(freeVetoDue(fx(1), now, false, 0)).toBe(false);
    expect(freeVetoDue(fx(8), now, false, 1)).toBe(false); // already asked before kickoff
  });
  it("second request only 15 to 45 minutes after kickoff, never a third, never with a veto", () => {
    expect(freeVetoDue(fx(-10), now, false, 1)).toBe(false);
    expect(freeVetoDue(fx(-15), now, false, 1)).toBe(true);
    expect(freeVetoDue(fx(-30), now, false, 0)).toBe(true); // missed the pre-game window
    expect(freeVetoDue(fx(-46), now, false, 1)).toBe(false);
    expect(freeVetoDue(fx(-30), now, false, 2)).toBe(false);
    expect(freeVetoDue(fx(-30), now, true, 1)).toBe(false);
    expect(freeVetoDue(fx(8, "cancelled"), now, false, 0)).toBe(false);
  });
});

describe("freeVetoDailyBudget", () => {
  it("spreads what is left above the reserve over the days until the reset", () => {
    // Measured 2026-11-10: 76 left, reset on 02/12 (22 days): (76 - 30) / 22 = 2 a day.
    expect(freeVetoDailyBudget(76, 30, "2026-12-02T04:06:34Z", now)).toBe(2);
    expect(freeVetoDailyBudget(500, 30, "2026-12-10T16:00:00Z", now)).toBe(12); // capped
    expect(freeVetoDailyBudget(40, 30, "2026-12-02T04:06:34Z", now)).toBe(1);   // at least one while above the reserve
  });
  it("fails closed at or below the reserve and with an unknown quota", () => {
    expect(freeVetoDailyBudget(30, 30, "2026-12-02T04:06:34Z", now)).toBe(0);
    expect(freeVetoDailyBudget(null, 30, null, now)).toBe(0);
  });
});

describe("free-plan veto payload (shape measured live on 2026-11-10)", () => {
  it("is parsed and accepted by the same rule as Pro", () => {
    const data = { entityType: "cs2_match_veto", matchId: "cs2-match-2400098", status: "completed", bestOf: 3,
      team1Id: "cs2-team-14008", team2Id: "cs2-team-13697", team1Name: "your end", team2Name: "DAMAJUANA", vetoStatus: "complete",
      vetoOrder: [
        { map: "dust2", order: 1, action: "ban", teamId: "cs2-team-13697", teamName: "DAMAJUANA", mapName: "dust2", mapNumber: null, played: false },
        { map: "nuke", order: 2, action: "ban", teamId: "cs2-team-14008", teamName: "your end", mapName: "nuke", mapNumber: null, played: false },
        { map: "cache", order: 3, action: "pick", teamId: "cs2-team-13697", teamName: "DAMAJUANA", mapName: "cache", mapNumber: 1, played: true },
        { map: "ancient", order: 4, action: "pick", teamId: "cs2-team-14008", teamName: "your end", mapName: "ancient", mapNumber: 2, played: true },
      ] };
    const v = parseCitoVeto(data);
    expect(v?.citoMatchId).toBe("cs2-match-2400098");
    expect(v?.steps.length).toBe(4);
    expect(vetoAcceptance(v!)).toEqual({ ok: true });
  });
});

describe("freeStatsBudget (post-game lines only use what the veto leaves)", () => {
  it("outside 04:00-08:00 UTC the veto keeps max(2, two thirds) of the budget", () => {
    expect(freeStatsBudget(2, 0, 0, 12)).toBe(0);   // 2 a day: all for the veto
    expect(freeStatsBudget(2, 0, 0, 22)).toBe(0);   // Brazilian evening games still have their veto request
    expect(freeStatsBudget(12, 0, 0, 12)).toBe(4);  // 12 a day: 8 veto, 4 lines
    expect(freeStatsBudget(12, 0, 3, 12)).toBe(1);
    expect(freeStatsBudget(12, 0, 4, 12)).toBe(0);
    expect(freeStatsBudget(12, 9, 2, 12)).toBe(1);  // never more than what is left
  });
  it("from 04:00 to 08:00 UTC the unused part is released, never beyond the budget", () => {
    expect(freeStatsBudget(2, 0, 0, 4)).toBe(2);
    expect(freeStatsBudget(2, 1, 0, 7)).toBe(1);
    expect(freeStatsBudget(2, 2, 0, 5)).toBe(0);
    expect(freeStatsBudget(2, 0, 0, 8)).toBe(0);
    expect(freeStatsBudget(0, 0, 0, 5)).toBe(0);
  });
});

