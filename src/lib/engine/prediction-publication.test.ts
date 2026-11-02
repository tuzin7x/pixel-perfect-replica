import {describe,expect,it} from "vitest";
import {selectUpcoming} from "./prediction-publication";
const now=Date.parse("2026-11-02T12:00:00Z");
const fixture=(id:string,hours:number,status="upcoming")=>({
  id,status,scheduledAt:new Date(now+hours*3600000).toISOString(),
});
const choices=[
  {matchId:"late",sufficientData:true},
  {matchId:"already",sufficientData:true},
  {matchId:"near",sufficientData:true},
  {matchId:"weak",sufficientData:false},
];
const games=[fixture("late",70),fixture("already",2),
  fixture("near",5),fixture("weak",3)];
describe("early fixture publication",()=>{
  it("prioritizes the nearest unrecorded fixtures",()=>{
    expect(selectUpcoming(choices,games,new Set(["already"]),now,1)
      .map(x=>x.matchId)).toEqual(["near"]);
  });
  it("does not need any external market to pick a fixture",()=>{
    expect(selectUpcoming(choices,games,new Set(),now,3)
      .map(x=>x.matchId)).toEqual(["already","near","late"]);
  });
  it("rejects expired, live and distant fixtures",()=>{
    const invalid=[fixture("near",.01),fixture("late",140),
      fixture("already",2,"live")];
    expect(selectUpcoming(choices,invalid,new Set(),now)).toEqual([]);
  });
  it("rejects invalid numeric scheduling arguments",()=>{
    expect(selectUpcoming(choices,games,new Set(),NaN)).toEqual([]);
    expect(selectUpcoming(choices,games,new Set(),now,0)).toEqual([]);
  });
});
