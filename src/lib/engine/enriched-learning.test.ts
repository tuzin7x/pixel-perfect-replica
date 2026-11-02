import {describe,expect,it} from "vitest";
import {trainEnrichedModel} from "./enriched-learning";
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
    expect(r.faceitSamples).toBeLessThan(15);
    expect(r.eligible).toBe(false);
  });
  it("does not infer player/team affiliation from demo global kill totals",()=>{
    const r=trainEnrichedModel({fixtures:fixtures(50),faceit:[],
      awpy:[{teamId:"a",observedAt:"2026-06-01T12:00:00Z",
        sourceMatchAt:"2026-01-01T12:00:00Z",adr:80,kast:70}],now});
    expect(r.awpySamples).toBe(0);
  });
});
