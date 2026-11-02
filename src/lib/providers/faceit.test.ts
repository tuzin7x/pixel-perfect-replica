import {describe,expect,it} from "vitest";
import {faceitUniqueTeam,normalizeFaceitResearch,faceitFields} from "./faceit";
describe("FACEIT v4 read-only research",()=>{
  it("refuses fuzzy or ambiguous team identity",()=>{
    expect(faceitUniqueTeam([{team_id:"id1",nickname:"Falcons Force"}],"Falcons")).toBeNull();
    expect(faceitUniqueTeam([{team_id:"id1",nickname:"Falcons"},{team_id:"id2",nickname:"Falcons"}],"Falcons")).toBeNull();
    expect(faceitUniqueTeam([{team_id:"id1",nickname:"FALCONS"}],"falcons")?.team_id).toBe("id1");
  });
  it("normalizes real player fields and does not invent absent stats",()=>{
    const v=normalizeFaceitResearch("player",{
      player_id:"abcdef01-1111",nickname:"testPlayer",
      games:{cs2:{faceit_elo:2150,skill_level:10}},
    },{lifetime:{"Matches":"100","Average K/D Ratio":"1.31"}},
    "2026-11-02T10:00:00Z");
    expect(v?.elo).toBe(2150);
    expect(v?.statistics).toHaveLength(2);
    expect(v?.segments).toEqual([]);
    expect(v?.game).toBe("cs2");
  });
  it("rejects nonnumeric and unsafe statistics",()=>{
    expect(faceitFields({"Matches":"15","Embedded":"<script>","bad":{"x":1}}))
      .toEqual([{name:"Matches",value:"15"}]);
    expect(normalizeFaceitResearch("team",{nickname:"A"},
      {lifetime:{}},new Date().toISOString())).toBeNull();
  });
});
