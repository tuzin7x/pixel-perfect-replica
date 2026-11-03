import {describe,expect,it} from "vitest";
import {lineupAsOf,lineupCoverage,type RosterObservation} from "./lineup-asof";

const P=["p1","p2","p3","p4","p5"];
const obs=(teamId:string,at:string,ids=P):RosterObservation=>({teamId,observedAt:at,playerIds:ids,sourceUrl:"https://api.pandascore.co/teams/1"});

describe("lineup known before kickoff",()=>{
  it("uses the latest observation at or before kickoff",()=>{
    const r=lineupAsOf([obs("A","2026-11-01T10:00:00Z"),obs("A","2026-11-02T10:00:00Z")],"A","2026-11-03T10:00:00Z");
    expect(r.status).toBe("known_before");
    expect(r.observedAt).toBe("2026-11-02T10:00:00Z");
  });
  it("never uses an observation made after kickoff (future information)",()=>{
    const r=lineupAsOf([obs("A","2026-11-04T10:00:00Z")],"A","2026-11-03T10:00:00Z");
    expect(r.status).toBe("after_kickoff_only");
    expect(r.playerIds).toEqual([]);
  });
  it("records a substitution between dated observations",()=>{
    const r=lineupAsOf([obs("A","2026-10-20T10:00:00Z"),obs("A","2026-11-02T10:00:00Z",["p1","p2","p3","p4","p9"])],
      "A","2026-11-03T10:00:00Z");
    expect(r.status).toBe("known_before");
    expect(r.change).toEqual({added:["p9"],removed:["p5"]});
  });
  it("marks two different lineups seen within 6h as a conflict",()=>{
    const r=lineupAsOf([obs("A","2026-11-02T08:00:00Z"),obs("A","2026-11-02T10:00:00Z",["p1","p2","p3","p4","p9"])],
      "A","2026-11-03T10:00:00Z");
    expect(r.status).toBe("conflict");
  });
  it("flags fewer than five players as incomplete and old data as stale",()=>{
    expect(lineupAsOf([obs("A","2026-11-02T10:00:00Z",["p1","p2"])],"A","2026-11-03T10:00:00Z").status).toBe("incomplete");
    expect(lineupAsOf([obs("A","2026-09-01T10:00:00Z")],"A","2026-11-03T10:00:00Z").status).toBe("stale");
  });
  it("is missing when the team has no observation",()=>{
    expect(lineupAsOf([],"A","2026-11-03T10:00:00Z").status).toBe("missing");
  });
});

describe("coverage counts distinct fixtures",()=>{
  it("collapses duplicated fixture rows from joins",()=>{
    const f={id:"m1",team1Id:"A",team2Id:"B",scheduledAt:"2026-11-03T10:00:00Z"};
    const c=lineupCoverage([f,f,{...f,id:"m2",team2Id:"C"}],[obs("A","2026-11-02T10:00:00Z"),obs("B","2026-11-02T10:00:00Z")]);
    expect(c).toEqual({fixtures:2,bothKnown:1,oneKnown:1,none:0,conflicts:0,futureOnly:0});
  });
});
