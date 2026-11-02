import {describe,expect,it} from "vitest";
import {competitiveContext} from "./competitive-context";
import type {EloFixture} from "./elo";
const kickoff="2026-11-09T20:00:00Z";
const game=(id:string,team1Id:string,team2Id:string,schedule:string,a:number,b:number):EloFixture=>({
  id,team1Id,team2Id,scheduledAt:schedule,
  team1Score:a,team2Score:b,status:"finished",format:"BO3",
});
describe("verified CS2 schedule congestion and repeat H2H",()=>{
  it("counts prior real schedules and ignores future results even if marked finished",()=>{
    const history=[
      game("a","a","x","2026-11-09T10:00:00Z",2,1),
      game("b","b","x","2026-11-08T12:00:00Z",1,2),
      game("c","a","b","2026-11-04T18:00:00Z",2,0),
      game("future","a","b","2026-11-11T20:00:00Z",2,0),
      game("old","a","b","2026-09-01T20:00:00Z",2,0),
    ];
    const m={id:"new",team1Id:"a",team2Id:"b",scheduledAt:kickoff};
    const c=competitiveContext(history,m);
    expect(c.team1.last24h).toBe(1);
    expect(c.team2.last24h).toBe(0);
    expect(c.meetings7d).toBe(1);
    expect(c.meetings30d).toBe(1);
    expect(c.h2h7d).toEqual({team1Wins:1,team2Wins:0,total:1});
    expect(c.team1.hoursSincePrevious).toBe(10);
    expect(c.evidence.some(e=>e.includes("24h"))).toBe(true);
    expect(c.uncertainties.some(e=>e.includes("não comprova fadiga"))).toBe(true);
    expect(competitiveContext([...history,game("future2","b","a","2026-11-12T00:00:00Z",2,1)],m)).toEqual(c);
  });
  it("never asserts fatigue with no date or duplicate team",()=>{
    const c=competitiveContext([], {id:"a",team1Id:"a",team2Id:"a",scheduledAt:"bad"});
    expect(c.hasScheduleEvidence).toBe(false);
    expect(c.evidence).toHaveLength(0);
  });
});
