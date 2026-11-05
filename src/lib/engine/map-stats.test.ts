import { describe, it, expect } from "vitest";
import { teamMapStats, compareMapPools, vetoTendencies } from "./map-stats";
const k = (s: string) => s.toLowerCase();
const at = Date.parse("2026-11-05T00:00:00Z");
const r = (d: number, t1: string, t2: string, map: string, s1: number, s2: number) =>
  ({ played_at: new Date(at - d * 86400_000).toISOString(), team1_name: t1, team2_name: t2, map_name: map, score1: s1, score2: s2 });
const rows = [r(1, "furia", "mouz", "Mirage", 13, 9), r(1, "furia", "mouz", "Inferno", 7, 13), r(5, "navi", "furia", "Mirage", 13, 11),
  r(10, "furia", "x", "Mirage", 13, 2), r(200, "furia", "y", "Mirage", 0, 13), r(-1, "furia", "z", "Nuke", 13, 0)];
describe("teamMapStats", () => {
  it("counts both sides, only inside the window and before asOf", () => {
    const s = teamMapStats(rows, "furia", k, at);
    expect(s.mapsPlayed).toBe(4);
    expect(s.maps[0]).toMatchObject({ map: "Mirage", played: 3, won: 2, roundDiff: 4 + -2 + 11 });
    expect(s.maps.find(m => m.map === "Nuke")).toBeUndefined();
  });
  it("compares pools and refuses an edge on thin samples", () => {
    const c = compareMapPools(teamMapStats(rows, "furia", k, at), teamMapStats(rows, "mouz", k, at));
    expect(c.find(x => x.map === "Mirage")).toMatchObject({ enough: false, edge: null });
  });
});

describe("vetoTendencies", () => {
  it("counts picks and bans in the window", () => {
    const v = (d: number, a: "pick" | "ban", m: string, key = "s" + d) => ({ played_at: new Date(at - d * 86400_000).toISOString(), team_name: "furia", action: a, map_name: m, match_key: key });
    const t = vetoTendencies([v(1, "ban", "Nuke"), v(2, "ban", "Nuke"), v(2, "pick", "Mirage"), v(300, "ban", "Train"), { ...v(1, "pick", "Inferno"), team_name: "mouz" }], "furia", k, at);
    expect(t).toEqual({ series: 2, picks: [{ map: "Mirage", n: 1 }], bans: [{ map: "Nuke", n: 2 }] });
  });
});
