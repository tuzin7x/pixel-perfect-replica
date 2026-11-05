import {describe,it,expect} from "vitest";
import {chooseRosterBatch,chooseFaceitBatch} from "./ingestion-priority";

const teams=Array.from({length:20},(_,i)=>({entity_id:"team-"+i}));
const players=Array.from({length:12},(_,i)=>({id:"player-"+i}));
describe("ingestion queue prioritizes coverage without starving general discovery",()=>{
  it("puts missing featured teams first, then rotates all other teams",()=>{
    const featured=new Set(["team-15","team-18"]);
    const batch=chooseRosterBatch(teams,featured,5,6);
    expect(batch.selected.map(t=>t.entity_id)).toEqual([
      "team-15","team-18","team-5","team-6","team-7","team-8",
    ]);
    expect(batch.priority).toHaveLength(2);
    expect(batch.rotating).toHaveLength(4);
  });
  it("respects batch limit and wraps the regular queue",()=>{
    const picked=chooseRosterBatch(teams,new Set(["team-1"]),99,6);
    expect(picked.selected).toHaveLength(6);
    expect(new Set(picked.selected.map(t=>t.entity_id)).size).toBe(6);
    expect(picked.priority[0]?.entity_id).toBe("team-1");
  });
  it("rotates important players and deduplicates overlap with general scan",()=>{
    const batch=chooseFaceitBatch(players,[
      {id:"player-7"},{id:"ordinary-1"},
    ],5,3);
    expect(batch.selected.map(p=>p.id)).toEqual([
      "player-5","player-6","player-7","ordinary-1",
    ]);
    expect(batch.priority).toHaveLength(3);
    const wrap=chooseFaceitBatch(players,[],11,3);
    expect(wrap.selected.map(p=>p.id)).toEqual([
      "player-11","player-0","player-1",
    ]);
  });
  it("handles empty queues and corrupted offsets without duplication",()=>{
    expect(chooseRosterBatch([],new Set(),100).selected).toEqual([]);
    expect(chooseFaceitBatch([],[],NaN).selected).toEqual([]);
    expect(chooseFaceitBatch([{id:"a"}],[{id:"a"}],-1).selected)
      .toEqual([{id:"a"}]);
  });
});

import { chooseKickoffTeams } from "./ingestion-priority";
describe("chooseKickoffTeams", () => {
  const m = (a: string, b: string, h: number) => ({ team1_id: a, team2_id: b, scheduled_at: new Date(Date.UTC(2026, 10, 5, h)).toISOString() });
  it("orders by kickoff, skips fresh/unlinked teams and duplicates, respects max", () => {
    const games = [m("c", "d", 15), m("a", "b", 10), m("a", "e", 20)];
    expect(chooseKickoffTeams(games, new Set(["b"]), new Set(["a", "b", "c", "d"]), 8)).toEqual(["a", "c", "d"]);
    expect(chooseKickoffTeams(games, new Set(), new Set(["a", "b", "c", "d", "e"]), 2)).toEqual(["a", "b"]);
  });
});
