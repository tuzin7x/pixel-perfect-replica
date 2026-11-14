import { describe, it, expect } from "vitest";
import { parseLiquipediaMatches, parseLpDate, parseMapVeto, seriesBestOf, templateParams } from "./liquipedia-matches";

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
  it("sums half and overtime scores when score1/score2 are absent", () => {
    const x = parseLiquipediaMatches(`{{Match|opponent1={{TeamOpponent|vitality}}|opponent2={{TeamOpponent|spirit}}|date=October 1, 2026 - 18:00 {{Abbr/CEST}}
      |map1={{Map|map=Nuke|finished=true|t1firstside=ct|t1t=5|t1ct=7|t2t=5|t2ct=7|o1t1firstside=ct|o1t1t=2|o1t1ct=2|o1t2t=1|o1t2ct=1}}
      |map2={{Map|map=Ancient|finished=true|t1firstside=t|t1t=8|t1ct=5|t2t=4|t2ct=3}}
      |map3={{Map|map=|finished=|t1firstside=|t1t=|t1ct=|t2t=|t2ct=}}}}
      {{Match|opponent1={{TeamOpponent|}}|opponent2={{TeamOpponent|}}|map1={{Map|map=|finished=|t1t=|t1ct=|t2t=|t2ct=}}}}`);
    expect(x).toHaveLength(1);
    expect(x[0]!.maps.map(m => [m.name, m.score1, m.score2])).toEqual([["Nuke", 16, 14], ["Ancient", 13, 7]]);
    expect(x[0]!.playedAt).toBe("2026-10-01T16:00:00.000Z");
  });
  it("reads the map veto per team (decider excluded)", () => {
    expect(ms[0]!.vetoes).toEqual([{ team: 1, action: "ban", map: "Ancient", round: 1 }, { team: 2, action: "ban", map: "Train", round: 1 }]);
    expect(ms[1]!.vetoes).toEqual([]);
  });
  it("parses dates conservatively", () => {
    expect(parseLpDate("March 3, 2026 - 20:00 {{Abbr/EEST}}")).toBe("2026-03-03T17:00:00.000Z");
    expect(parseLpDate("soon")).toBeNull();
  });
  it("reads best-of from the enclosing Matchlist, else from consistent map slots", () => {
    const x = parseLiquipediaMatches(`{{Matchlist|id=x1|bestof=3
|M1={{Match|opponent1={{TeamOpponent|a}}|opponent2={{TeamOpponent|b}}|date=2026-11-01
  |map1={{Map|map=Nuke|score1=13|score2=5}}|map2={{Map|map=Anubis|score1=13|score2=7}}}}
}}
{{Matchlist|id=x2
|M1={{Match|opponent1={{TeamOpponent|c}}|opponent2={{TeamOpponent|d}}|date=2026-11-02
  |map1={{Map|map=Nuke|score1=13|score2=5}}|map2={{Map|map=Anubis|score1=7|score2=13}}|map3={{Map|map=Inferno|score1=13|score2=11}}}}
|M2={{Match|opponent1={{TeamOpponent|e}}|opponent2={{TeamOpponent|f}}|date=2026-11-02
  |map1={{Map|map=Nuke|score1=13|score2=5}}|map2={{Map|map=|finished=skip}}|map3={{Map|map=|finished=skip}}}}
}}`);
    expect(x.map(m => [m.team1, m.bestOf])).toEqual([["a", 3], ["c", 3], ["e", null]]);
    expect(seriesBestOf(null, null, 3, [{ index: 1, name: "Nuke", score1: 13, score2: 2 }, { index: 2, name: "Inferno", score1: 13, score2: 2 }])).toBe(3);
    expect(seriesBestOf(null, null, 2, [])).toBeNull();
    expect(seriesBestOf(5, 3, 3, [])).toBe(5);
  });
  it("reads veto variants and never the decider", () => {
    expect(parseMapVeto("{{MapVeto|types=Ban,Pick,decider|map1t1=Nuke|map1t2=Train|t1map2=Mirage|decider=Dust2}}")).toEqual([
      { team: 1, action: "ban", map: "Nuke", round: 1 }, { team: 2, action: "ban", map: "Train", round: 1 },
      { team: 1, action: "pick", map: "Mirage", round: 2 }]);
    expect(parseMapVeto("{{Other|types=ban|t1map1=Nuke}}")).toEqual([]);
  });
});

// Re-audit item 19 (2026-11-14): 0 veto rows from 936 pages; the collectors now count veto templates in
// the raw text so a parser gap (templates seen, 0 parsed) is told apart from a page without vetoes.
import { vetoTemplateCount } from "./liquipedia-matches";
describe("veto templates in the raw page text (re-audit item 19)", () => {
  it("counts MapVeto templates and veto parameters, ignoring comments", () => {
    expect(vetoTemplateCount("|mapveto={{MapVeto|types=ban|t1map1=Nuke}}")).toBe(2);
    expect(vetoTemplateCount("{{Map Veto|types=ban}} <!-- {{MapVeto}} -->")).toBe(1);
    expect(vetoTemplateCount("{{Match|map1={{Map|map=Nuke|score1=13|score2=5}}}}")).toBe(0);
    expect(vetoTemplateCount("|veto={{Vetoes|types=pick}}")).toBe(2);
  });
  it("a page whose matches carry vetoes parses them (so templates seen with 0 parsed would be a parser gap)", () => {
    const page = "{{Match|opponent1={{TeamOpponent|vitality}}|opponent2={{TeamOpponent|g2}}|date=June 1, 2026 - 15:00 {{Abbr/UTC}}" +
      "|map1={{Map|map=Mirage|score1=13|score2=10|finished=true}}|mapveto={{MapVeto|types=ban,pick,decider|t1map1=Nuke|t2map1=Train|t1map2=Mirage|t2map2=Inferno|decider=Ancient}}}}";
    expect(vetoTemplateCount(page)).toBeGreaterThan(0);
    expect(parseLiquipediaMatches(page)[0]?.vetoes.length).toBe(4);
  });
});
