import {describe,expect,it} from "vitest";
import {matchHeading,looksLikeCompetitionStage} from "./match-heading";

describe("shared match header",()=>{
  it("shows actual championship before smaller group",()=>{
    expect(matchHeading({tournamentName:"IEM Beijing 2026",stage:"Group A"}))
      .toEqual({title:"IEM Beijing 2026",stage:"Group A"});
  });
  it("replaces an incorrectly stored Group A title with the live event without duplicating it",()=>{
    expect(matchHeading({tournamentName:"Group A",stage:null,liveEventName:"IEM Beijing 2026"}))
      .toEqual({title:"IEM Beijing 2026",stage:"Group A"});
  });
  it("does not pretend a group is a championship when source omits event name",()=>{
    expect(matchHeading({tournamentName:"Group B",stage:null}))
      .toEqual({title:"Campeonato não informado",stage:"Group B"});
  });
  it("does not treat true championship names as groups",()=>{
    expect(looksLikeCompetitionStage("Group Stage")).toBe(true);
    expect(looksLikeCompetitionStage("Playoffs")).toBe(true);
    expect(looksLikeCompetitionStage("IEM Beijing 2026")).toBe(false);
  });
});
