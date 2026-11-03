import { describe, expect, it } from "vitest";
import { teamSeriesHistory, recordOf, headToHeadSeries, type HistorySeriesInput } from "./team-history";

const g = (id: string, at: string, t1: string, t2: string, s1: number | null, s2: number | null,
  extra: Partial<HistorySeriesInput> = {}): HistorySeriesInput => ({
  id, scheduled_at: at, team1_id: t1, team2_id: t2, team1_score: s1, team2_score: s2,
  team1: { name: t1.toUpperCase() }, team2: { name: t2.toUpperCase() }, status: "finished", ...extra,
});

const games = [
  g("1", "2026-10-01T10:00:00Z", "aur", "g2", 2, 1, { format: "BO3", tournament: { name: "IEM" } }),
  g("2", "2026-10-02T10:00:00Z", "nav", "aur", 3, 2, { format: "BO5" }),
  g("3", "2026-10-03T10:00:00Z", "aur", "fur", 1, 0, { format: "BO1" }),
  g("4", "2026-10-04T10:00:00Z", "vit", "aur", 0, 2),
  g("5", "2026-10-05T10:00:00Z", "aur", "mouz", 1, 1),             // tie → skipped
  g("6", "2026-10-06T10:00:00Z", "aur", "spirit", null, null),     // no score
  g("7", "2026-10-07T10:00:00Z", "aur", "faze", 2, 0, { status: "upcoming" }),
  g("8", "2026-10-08T10:00:00Z", "liquid", "aur", 0, 2),
  g("9", "2026-11-04T10:00:00Z", "aur", "fut", 0, 2),             // after kickoff
];

describe("opponent-aware team history", () => {
  const items = teamSeriesHistory(games, "aur", "2026-11-03T02:00:00Z", 5);
  it("returns the last five finished series, newest first", () => {
    expect(items.map((i) => i.id)).toEqual(["8", "4", "3", "2", "1"]);
  });
  it("names the correct opponent and orders the score from the team's side (incl. team2)", () => {
    expect(items[0]).toMatchObject({ opponentName: "LIQUID", result: "W", scoreFor: 2, scoreAgainst: 0 });
    expect(items[3]).toMatchObject({ opponentName: "NAV", result: "L", scoreFor: 2, scoreAgainst: 3, format: "BO5" });
    expect(items[4]).toMatchObject({ opponentName: "G2", result: "W", scoreFor: 2, scoreAgainst: 1, format: "BO3", tournament: "IEM" });
    expect(items[2]).toMatchObject({ format: "BO1", scoreFor: 1, scoreAgainst: 0 });
  });
  it("never includes series at or after the analysed kickoff", () => {
    expect(teamSeriesHistory(games, "aur", "2026-10-04T10:00:00Z").map((i) => i.id)).toEqual(["3", "2", "1"]);
  });
  it("skips ties, missing scores and unfinished rows", () => {
    expect(items.some((i) => ["5", "6", "7"].includes(i.id))).toBe(false);
  });
  it("is empty without a team or history", () => {
    expect(teamSeriesHistory(games, null, null)).toEqual([]);
    expect(teamSeriesHistory([], "aur", null)).toEqual([]);
  });
  it("summarises the record", () => {
    expect(recordOf(items)).toEqual({ wins: 4, losses: 1 });
  });
});

describe("headToHeadSeries (shared H2H rule)", () => {
  const g = (id: string, at: string, t1: string, t2: string, s1: number, s2: number, status = "finished") =>
    ({ id, scheduled_at: at, team1_id: t1, team2_id: t2, team1_score: s1, team2_score: s2, status });
  const games = [
    g("a", "2026-10-01T10:00:00Z", "A", "B", 2, 1),
    g("a-dup", "2026-10-01T10:30:00Z", "B", "A", 1, 2), // same fixture from another feed
    g("b", "2026-10-10T10:00:00Z", "B", "A", 2, 0),     // A is team2 here
    g("c", "2026-11-02T20:00:00Z", "A", "B", 2, 0),     // within 24h embargo
    g("d", "2026-10-05T10:00:00Z", "A", "B", 1, 1),     // tie: never counted
    g("e", "2026-10-06T10:00:00Z", "A", "B", 0, 0, "live"),
    g("f", "2026-11-04T10:00:00Z", "A", "B", 2, 0),     // future result
  ];
  it("dedupes, respects the 24h embargo, ignores ties/live/future and orients by team1", () => {
    const r = headToHeadSeries(games, "A", "B", "2026-11-03T02:00:00Z");
    expect(r.total).toBe(2);
    expect(r.team1Wins).toBe(1);
    expect(r.team2Wins).toBe(1);
    expect(r.items.map((i) => i.id)).toEqual(["b", "a-dup"]);
  });
  it("no ids -> empty", () => {
    expect(headToHeadSeries(games, null, "B", "2026-11-03T02:00:00Z").total).toBe(0);
  });
});
