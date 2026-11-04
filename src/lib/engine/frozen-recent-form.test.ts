import { describe, expect, it } from "vitest";
import { freezeRecentForm } from "./frozen-recent-form";
import type { EloFixture } from "./elo";

const H = 3_600_000, NOW = Date.parse("2026-11-03T12:00:00Z");
const row = (id: string, hoursBefore: number, a: string, b: string, winner: string, status = "finished"): EloFixture => ({
  id, scheduledAt: new Date(NOW - hoursBefore * H).toISOString(),
  status, format: "BO3", team1Id: a, team2Id: b,
  team1Score: winner === a ? 2 : 1, team2Score: winner === b ? 2 : 1,
});
describe("frozen five-series form", () => {
  it("uses only official past results beyond the 24h recording embargo", () => {
    const base = [
      row("valid-a", 30, "A", "C", "A"),
      row("valid-b", 60, "B", "C", "C"),
      row("fresh-win", 5, "A", "C", "A"),
      row("future-result", -4, "B", "C", "B"),
      row("live", 40, "A", "C", "A", "live"),
      { ...row("partial", 50, "B", "C", "B"), team1Score: 1, team2Score: 0 },
    ];
    const snap = freezeRecentForm(base, "A", "B", NOW, new Date(NOW + 6 * H).toISOString());
    expect(snap).toEqual({
      cutoffAt: new Date(NOW - 24 * H).toISOString(),
      embargoHours: 24, maxSeries: 5,
      team1: { played: 1, wins: 1 }, team2: { played: 1, wins: 0 },
    });
    // Even changing the most recent unembargoed result cannot alter the snapshot.
    expect(freezeRecentForm(base.map(m => m.id === "fresh-win" ?
      { ...m, team1Score: 0, team2Score: 2 } : m),
      "A", "B", NOW, new Date(NOW + 6 * H).toISOString())).toEqual(snap);
  });
  it("anchors to recording, not future kickoff", () => {
    const games = [row("fresh", 12, "A", "B", "A")];
    const snap = freezeRecentForm(games, "A", "B", NOW, new Date(NOW + 5 * 24 * H).toISOString());
    expect(snap.team1.played).toBe(0);
    expect(snap.team2.played).toBe(0);
  });
  it("uses the last five games only, with deterministic ordering", () => {
    const games = Array.from({ length: 8 }, (_, i) => row("g" + i, 30 + i * 26, "A", "C", i < 3 ? "A" : "C"));
    const snap = freezeRecentForm([...games].reverse(), "A", "B", NOW, new Date(NOW + H).toISOString());
    expect(snap.team1).toEqual({ played: 5, wins: 3 });
    expect(snap.team2).toEqual({ played: 0, wins: 0 });
  });
  it("rejects invalid IDs and timestamps", () => {
    expect(() => freezeRecentForm([], "A", "A", NOW, new Date(NOW + H).toISOString())).toThrow();
    expect(() => freezeRecentForm([], "A", "B", Number.NaN, new Date(NOW + H).toISOString())).toThrow();
  });
});
