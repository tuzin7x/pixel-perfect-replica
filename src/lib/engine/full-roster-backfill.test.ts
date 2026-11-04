import {describe,expect,it} from "vitest";
import {chooseFullRosterBatch,unambiguousProviderTeams} from "./full-roster-backfill";

const teams=Array.from({length:50},(_,i)=>({
  entity_id:"team-"+String(i).padStart(3,"0"),
  external_id:String(i+3000),
}));

describe("full licensed CS2 roster backfill selection",()=>{
  it("refuses provider identity collisions, even for valid numeric IDs",()=>{
    const result=unambiguousProviderTeams([
      {entity_id:"a",external_id:"10"},
      {entity_id:"a",external_id:"10"},
      {entity_id:"b",external_id:"11"},
      {entity_id:"b",external_id:"12"},
      {entity_id:"c",external_id:"malformed?id=1"},
    ]);
    expect(result.teams).toEqual([{entity_id:"a",external_id:"10"}]);
    expect(result.conflictedIds).toEqual(["b"]);
  });
  it("prioritizes unfilled upcoming teams and rotates ordinary teams",()=>{
    const counts=new Map([["team-000",5],["team-001",6]]);
    const upcoming=new Set(["team-003","team-004","team-005","team-006","team-007"]);
    const pick=chooseFullRosterBatch(teams,counts,upcoming,"","",12);
    expect(pick.total).toBe(50);
    expect(pick.missing).toBe(48);
    expect(pick.urgent.map(t=>t.entity_id)).toEqual([
      "team-003","team-004","team-005","team-006",
    ]);
    expect(pick.general).toHaveLength(8);
    expect(pick.selected).toHaveLength(12);
    expect(pick.selected.every(t=>!["team-000","team-001"].includes(t.entity_id)))
      .toBe(true);
    expect(new Set(pick.selected.map(t=>t.entity_id)).size).toBe(12);
  });
  it("resumes from last provider team IDs after successful import",()=>{
    const first=chooseFullRosterBatch(teams,new Map(),new Set(),"","",12);
    const second=chooseFullRosterBatch(teams,new Map(),new Set(),
      first.nextUrgent,first.nextGeneral,12);
    expect(first.selected.map(t=>t.entity_id)).toEqual(
      teams.slice(0,12).map(t=>t.entity_id));
    expect(second.selected.map(t=>t.entity_id)).toEqual(
      teams.slice(12,24).map(t=>t.entity_id));
  });
  it("skips covered teams without resetting cursor and wraps around",()=>{
    const counts=new Map(teams.slice(0,47).map(t=>[t.entity_id,5]));
    const result=chooseFullRosterBatch(teams,counts,new Set(),"","team-048");
    expect(result.selected.map(t=>t.entity_id)).toEqual([
      "team-049","team-047","team-048",
    ]);
    expect(result.missing).toBe(3);
  });
  it("does not silently accept oversized batches or invalid external IDs",()=>{
    expect(()=>chooseFullRosterBatch(teams,new Map(),new Set(),"","",21)).toThrow();
    const valid=chooseFullRosterBatch([
      {entity_id:"valid",external_id:"123"},
      {entity_id:"bad",external_id:"hack?token=foo"},
    ],new Map(),new Set(),"","",12);
    expect(valid.total).toBe(1);
    expect(valid.selected[0]?.entity_id).toBe("valid");
  });
  it("does not generate any rows without verified eligible provider teams",()=>{
    const empty=chooseFullRosterBatch([],new Map(),new Set(),"","");
    expect(empty.selected).toEqual([]);
    expect(empty.missing).toBe(0);
  });
});
