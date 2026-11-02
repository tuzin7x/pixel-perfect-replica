import {describe,expect,it} from "vitest";
import {trainEnrichedModel,pairedImprovementLower95} from "./enriched-learning";
import type {EloFixture} from "./elo";
const fixtures=(n:number):EloFixture[]=>
  Array.from({length:n},(_,i)=>({
    id:"match-"+i,team1Id:"a",team2Id:"b",
    team1Score:i%3===0?0:2,team2Score:i%3===0?2:1,
    status:"finished",scheduledAt:new Date(
      Date.UTC(2026,0,2+i*2,12)).toISOString(),
  }));
const now=Date.UTC(2026,10,2);
describe("real as-of training with 24h embargo",()=>{
  it("never promotes a challenger without real pregame evidence",()=>{
    const r=trainEnrichedModel({fixtures:fixtures(120),faceit:[],awpy:[],now});
    expect(r.eligible).toBe(false);
    expect(r.trainCount+r.holdoutCount).toBe(0);
    expect(r.predict("a","b",now+86_400_000)).toBeNull();
  });
  it("does not let a late FACEIT snapshot contaminate earlier games",()=>{
    const rows=[{teamId:"a",observedAt:"2026-03-01T12:00:00Z",
      matchesPlayed:100,winRate:.72},
      {teamId:"b",observedAt:"2026-03-01T12:00:00Z",
        matchesPlayed:90,winRate:.42}];
    const r=trainEnrichedModel({fixtures:fixtures(55),faceit:rows,awpy:[],now});
    expect(r.faceitSamples).toBeGreaterThan(0);
    expect(r.faceitSamples).toBeLessThan(55);
    expect(r.eligible).toBe(false);
  });
  it("does not infer player/team affiliation from demo global kill totals",()=>{
    const r=trainEnrichedModel({fixtures:fixtures(50),faceit:[],
      awpy:[{teamId:"a",observedAt:"2026-06-01T12:00:00Z",
        sourceMatchAt:"2026-01-01T12:00:00Z",adr:80,kast:70}],now});
    expect(r.awpySamples).toBe(0);
  });
  it("cannot claim improvement on identical chronological forecasts",()=>{
    const actual=[{p:.7,y:1 as const},{p:.2,y:0 as const},{p:.6,y:1 as const}];
    expect(pairedImprovementLower95(actual,actual)).toBe(0);
    expect(pairedImprovementLower95([],[])).toBeNull();
  });
  it("rejects a model concentrated in only two teams",()=>{
    const faceit=Array.from({length:20},(_,i)=>["a","b"].map(teamId=>({teamId,observedAt:new Date(Date.UTC(2026,0,8+i*40,12)).toISOString(),matchesPlayed:100,winRate:teamId==="a"?.65:.35}))).flat();
    const result=trainEnrichedModel({fixtures:fixtures(360),faceit,awpy:[],
      now:Date.UTC(2028,0,1)});
    expect(result.holdoutCount).toBeGreaterThanOrEqual(80);
    expect(result.diverseTeamCount).toBe(2);
    expect(result.eligible).toBe(false);
  });
});
