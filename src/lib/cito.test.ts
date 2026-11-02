import { describe, expect, it } from "vitest";
import { citoMatchId, normalizeCitoLiveList } from "./cito.server";

describe("CitoAPI integration safety and live normalization", () => {
  it("normalizes a documented live list response", () => {
    const rows = normalizeCitoLiveList([{
      matchId: "cs2-match-2398731",
      status: "live",
      eventName: "ESL Pro League Season 24",
      team1Name: "Vitality",
      team2Name: "Natus Vincere",
      score: {team1:1,team2:1},
      currentMap:"de_mirage",
      currentMapScore:{team1:5,team2:2},
      currentRound:8,
      bestOf:3,
    }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.score1).toBe(1);
    expect(rows[0]?.mapScore2).toBe(2);
    expect(rows[0]?.round).toBe(8);
    expect(rows[0]?.map).toBe("de_mirage");
  });
  it("ignores invalid ids, unexpected items and empty lists", () => {
    expect(normalizeCitoLiveList({not:"an array"})).toEqual([]);
    expect(normalizeCitoLiveList([{matchId:"../secret"},null,{}])).toEqual([]);
  });
  it("only permits documented Cito match ids", () => {
    expect(citoMatchId("cs2-match-12345")).toBe("cs2-match-12345");
    expect(()=>citoMatchId("https://evil.example")).toThrow();
    expect(()=>citoMatchId("../../private")).toThrow();
    expect(()=>citoMatchId("cs2-match-123/scoreboard")).toThrow();
  });
});
