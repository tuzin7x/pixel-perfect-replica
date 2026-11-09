import { describe, it, expect } from "vitest";
import { teamMapStats, compareMapPools, vetoTendencies, activeMapPool, probableVeto, PROBABLE_VETO_MIN_MAPS } from "./map-stats";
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

describe("probable veto by frequency (display only)", () => {
  const POOL7 = ["Ancient", "Anubis", "Dust II", "Inferno", "Mirage", "Nuke", "Train"];
  // 210 maps spread over 7 maps (30 each) + 1 rare map below the 3% share.
  const league = POOL7.flatMap((m, i) => Array.from({ length: 30 }, (_, j) => r(2 + ((i + j) % 80), "a" + j, "b" + j, m, 13, 7)))
    .concat([r(3, "q", "w", "Vertigo", 13, 5)]);
  it("derives the active pool from the window (>= 3% share, top 7), else the fallback", () => {
    const p = activeMapPool(league, at);
    expect(p).toMatchObject({ source: "dados", totalMaps: 211 });
    expect(p.maps).toEqual([...POOL7].sort());
    const small = activeMapPool(rows, at);
    expect(small.source).toBe("padrão");
    expect(small.maps).toHaveLength(7);
  });
  it("lists 0-game pool maps as probable bans and the 2 most played as probable picks, with n and period", () => {
    const pool = activeMapPool(league, at);
    const team = [...Array(5)].map((_, i) => r(i + 1, "furia", "x" + i, "Mirage", 13, 9))
      .concat([r(6, "furia", "y", "Inferno", 9, 13), r(7, "furia", "y", "Inferno", 13, 4), r(8, "furia", "z", "Nuke", 13, 4)]);
    const v = probableVeto(teamMapStats(team, "furia", k, at), pool, at);
    expect(v.eligible).toBe(true);
    expect(v.mapsPlayed).toBe(PROBABLE_VETO_MIN_MAPS);
    expect(v.likelyBans).toEqual(["Ancient", "Anubis", "Dust II", "Train"]);
    expect(v.likelyPicks).toEqual([{ map: "Mirage", n: 5 }, { map: "Inferno", n: 2 }]);
    expect(v.from).toBe(new Date(at - 90 * 86400_000).toISOString());
    expect(v.to).toBe(new Date(at).toISOString());
  });
  it("shows no tendency below 8 maps in 90 days and ignores maps outside the pool", () => {
    const pool = activeMapPool(league, at);
    const v = probableVeto(teamMapStats(rows, "furia", k, at), pool, at);
    expect(v).toMatchObject({ eligible: false, mapsPlayed: 4, likelyBans: [], likelyPicks: [] });
    const off = [...Array(8)].map((_, i) => r(i + 1, "furia", "o" + i, "Cache", 13, 2));
    const w = probableVeto(teamMapStats(off, "furia", k, at), pool, at);
    expect(w.likelyPicks).toEqual([]);
    expect(w.likelyBans).toEqual(pool.maps);
  });
});
