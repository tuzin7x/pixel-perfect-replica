import {describe,expect,it} from "vitest";
import {catalogDedupeKeys,duplicatesFixture} from "./schedule-board";
import {historyAnchor,teamSeriesHistory} from "./engine/team-history";

const row=(status:string,at:string|null)=>({status,scheduled_at:at,
  team1:{name:"Liquid"},team2:{name:"PARIVISION"},tournament:{name:"IEM Beijing 2026"}});
const market={team1:"Team Liquid",team2:"PARIVISION",kickoff:"2026-11-03T02:00:00Z",tournament:"IEM Beijing"};

describe("Polymarket-only card vs closed official fixture",()=>{
  it("a finished official fixture removes the same series' Gamma-only card",()=>{
    const keys=catalogDedupeKeys([], [row("finished","2026-11-03T02:04:18Z")]);
    expect(duplicatesFixture(market,keys)).toBe(true);
  });
  it("a cancelled fixture also removes it",()=>{
    expect(duplicatesFixture(market,catalogDedupeKeys([],[row("cancelled","2026-11-03T02:04:18Z")]))).toBe(true);
  });
  it("without any matching fixture the Gamma-only card stays",()=>{
    expect(duplicatesFixture(market,catalogDedupeKeys([],[]))).toBe(false);
  });
  it("closed fixtures without a kickoff are never used to match",()=>{
    expect(catalogDedupeKeys([],[row("finished",null)])).toHaveLength(0);
  });
});

describe("history cutoff for matches without an official date",()=>{
  const now="2026-11-03T04:00:00Z";
  it("uses the official kickoff when present",()=>{
    expect(historyAnchor("finished","2025-06-10T18:00:00Z",now)).toBe("2025-06-10T18:00:00Z");
  });
  it("an undated finished/cancelled match has no history anchor",()=>{
    expect(historyAnchor("finished",null,now)).toBeNull();
    expect(historyAnchor("cancelled",null,now)).toBeNull();
  });
  it("an undated upcoming match uses the viewing time",()=>{
    expect(historyAnchor("upcoming",null,now)).toBe(now);
  });
  it("later results never enter a dated match's history",()=>{
    const games=[{id:"g1",status:"finished",scheduled_at:"2026-10-26T18:00:00Z",team1_id:"a",team2_id:"x",team1_score:2,team2_score:1},
      {id:"g0",status:"finished",scheduled_at:"2025-06-01T18:00:00Z",team1_id:"a",team2_id:"y",team1_score:0,team2_score:2}];
    expect(teamSeriesHistory(games as never,"a","2025-06-10T18:00:00Z").map(i=>i.id)).toEqual(["g0"]);
  });
});
