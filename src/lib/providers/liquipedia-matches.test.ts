import { describe, it, expect } from "vitest";
import { parseLiquipediaMatches, parseLpDate, templateParams } from "./liquipedia-matches";

const page = `
==Playoffs==
{{Bracket|Bracket/4|id=abc
|R1M1={{Match
    |bestof=3
    |opponent1={{TeamOpponent|natus vincere}}
    |opponent2={{TeamOpponent|parivision}}
    |date=November 6, 2026 - 14:30 {{Abbr/CET}}
    |finished=true
    |mapveto={{MapVeto|firstpick=1|types=ban,ban,pick,pick,ban,ban,decider|t1map1=Ancient|t2map1=Train}}
    |map1={{Map|map=Mirage|score1=13|score2=9|finished=true|t1firstside=ct|t1t=7|t1ct=6|t2t=4|t2ct=5}}
    |map2={{Map|map=Inferno|score1=8|score2=13|finished=true}}
    |map3={{Map|map=de_dust2|score1=16|score2=14|finished=true}}<!-- OT -->
}}
|R1M2={{Match|opponent1={{TeamOpponent|furia}}|opponent2={{TeamOpponent|tbd}}|map1={{Map|map=Nuke|score1=13|score2=2}}}}
|R2M1={{Match|bestof=1|opponent1={{TeamOpponent|furia}}|opponent2={{TeamOpponent|mouz}}|date=2026-11-07 18:00 {{Abbr/UTC}}
    |map1={{Map|map=Anubis|score1=|score2=|finished=}}}}
|R2M2={{Match|bestof=1|opponent1={{TeamOpponent|furia}}|opponent2={{TeamOpponent|mouz}}|date=2026-11-07
    |map1={{Map|map=Anubis|score1=13|score2=11}}}}
}}`;

describe("Liquipedia match parser", () => {
  const ms = parseLiquipediaMatches(page);
  it("reads finished series with maps and scores", () => {
    expect(ms).toHaveLength(2);
    expect(ms[0]).toMatchObject({ team1: "natus vincere", team2: "parivision", bestOf: 3, playedAt: "2026-11-06T13:30:00.000Z" });
    expect(ms[0]!.maps.map(m => [m.name, m.score1, m.score2])).toEqual([["Mirage", 13, 9], ["Inferno", 8, 13], ["Dust2", 16, 14]]);
  });
  it("skips TBD opponents and unplayed maps; date-only goes to noon UTC", () => {
    expect(ms[1]).toMatchObject({ team1: "furia", team2: "mouz", playedAt: "2026-11-07T12:00:00.000Z", bestOf: 1 });
    expect(ms[1]!.maps).toHaveLength(1);
  });
  it("keeps nested templates inside params", () => {
    const p = templateParams("Match|opponent1={{TeamOpponent|a|score=1}}|x=[[A|B]]").named;
    expect(p.get("opponent1")).toBe("{{TeamOpponent|a|score=1}}");
    expect(p.get("x")).toBe("[[A|B]]");
  });
  it("parses dates conservatively", () => {
    expect(parseLpDate("March 3, 2026 - 20:00 {{Abbr/EEST}}")).toBe("2026-03-03T17:00:00.000Z");
    expect(parseLpDate("soon")).toBeNull();
  });
});
