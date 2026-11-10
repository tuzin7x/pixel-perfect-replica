import {describe,expect,it} from "vitest";
import {competitiveContext,withRecentAgenda,LOAD_WINDOW_MS} from "./competitive-context";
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
  it("adds the 24h agenda to rest and load without leaking any result",()=>{
    // Honvéd case: embargoed history ends 71,8 h before, but a BO3 is scheduled at 18:00.
    const k=Date.parse("2026-11-09T19:30:00Z");
    const history=[game("old","h","x","2026-11-06T19:42:00Z",2,0)];
    const agenda=[
      {id:"bo3",team1Id:"r","team2Id":"h",scheduledAt:"2026-11-09T18:00:00Z",status:"finished",format:"BO3"},
      {id:"gone",team1Id:"h",team2Id:"q",scheduledAt:"2026-11-09T12:00:00Z",status:"cancelled"},
      {id:"later",team1Id:"h",team2Id:"q",scheduledAt:"2026-11-09T21:00:00Z",status:"upcoming"},
      {id:"old",team1Id:"h",team2Id:"x",scheduledAt:"2026-11-06T19:42:00Z",status:"finished"},
    ];
    const merged=withRecentAgenda(history,agenda,k);
    expect(merged.map(m=>[m.id,m.status,m.team1Score])).toEqual([["old","finished",2],["bo3","upcoming",null]]);
    const c=competitiveContext(merged,{id:"m",team1Id:"h",team2Id:"n",scheduledAt:"2026-11-09T19:30:00Z"});
    expect(c.team1.hoursSincePrevious).toBe(1.5);
    expect(c.team1.last24h).toBe(1);
    expect(c.h2h7d.total).toBe(0);
  });
  it("counts the 48h load (ensemble window) with the 48h agenda, keeping rest on the 24h agenda",()=>{
    // Analista Esportivo v1 (C4): an embargoed history misses a BO1 30h before kickoff.
    const k=Date.parse("2026-11-09T19:30:00Z");
    const history=[game("old","h","x","2026-11-06T19:42:00Z",2,0)];
    const agenda=[
      {id:"d1",team1Id:"h",team2Id:"q",scheduledAt:"2026-11-08T13:30:00Z",status:"finished",format:"BO1"},
      {id:"d0",team1Id:"h",team2Id:"r",scheduledAt:"2026-11-09T15:30:00Z",status:"upcoming",format:"BO1"},
      {id:"far",team1Id:"h",team2Id:"r",scheduledAt:"2026-11-07T15:00:00Z",status:"finished",format:"BO1"},
      {id:"gone",team1Id:"h",team2Id:"s",scheduledAt:"2026-11-08T20:00:00Z",status:"cancelled",format:"BO1"},
    ];
    const fixture={id:"m",team1Id:"h",team2Id:"n",scheduledAt:"2026-11-09T19:30:00Z"};
    const rest=competitiveContext(withRecentAgenda(history,agenda,k),fixture);
    const load=competitiveContext(withRecentAgenda(history,agenda,k,LOAD_WINDOW_MS),fixture);
    expect(LOAD_WINDOW_MS).toBe(48*3600_000);
    expect(rest.team1.last24h).toBe(1);
    expect(rest.team1.hoursSincePrevious).toBe(4);
    expect(load.team1.last48h).toBe(2);
    expect(load.team2.last48h).toBe(0);
  });
});
