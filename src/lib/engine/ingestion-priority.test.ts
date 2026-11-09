import {describe,it,expect} from "vitest";
import {chooseRosterBatch,chooseFaceitBatch,takeUnlinkedFaceitPage} from "./ingestion-priority";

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
  it("puts never-observed teams first (kickoff order kept inside each group)", () => {
    const games = [m("c", "d", 15), m("a", "b", 10), m("a", "e", 20)];
    const all = new Set(["a", "b", "c", "d", "e"]);
    expect(chooseKickoffTeams(games, new Set(), all, 8, new Set(["e", "d"]))).toEqual(["d", "e", "a", "b", "c"]);
    expect(chooseKickoffTeams(games, new Set(), all, 2, new Set(["e"]))).toEqual(["e", "a"]);
  });
  it("covers a 39-team queue in one run by default (data-engineer review: 8 left it ~7h)", () => {
    const games = Array.from({ length: 20 }, (_, i) => m("t" + 2 * i, "t" + (2 * i + 1), i % 24));
    const linked = new Set(games.flatMap((g) => [g.team1_id, g.team2_id]).slice(0, 39));
    expect(KICKOFF_MAX_TEAMS).toBeGreaterThanOrEqual(39);
    expect(chooseKickoffTeams(games, new Set(), linked)).toHaveLength(39);
  });
});

import { KICKOFF_MAX_TEAMS, kickoffNeverObserved } from "./ingestion-priority";
describe("kickoffNeverObserved", () => {
  const NOW = Date.UTC(2026, 10, 9, 12);
  it("selects teams playing in the next 24h with no observation at all", () => {
    const next = new Map([["new", NOW + 3 * 3600_000], ["seenOld", NOW + 3 * 3600_000], ["fresh", NOW + 3600_000], ["later", NOW + 30 * 3600_000]]);
    const out = kickoffNeverObserved({ now: NOW, nextKickoff: next, lastSnapshotAt: new Map([["fresh", NOW - 3600_000]]),
      everObserved: new Set(["seenOld"]) });
    expect([...out]).toEqual(["new"]);
  });
});

describe("unlinked FACEIT rotating backlog",()=>{
  it("skips linked rows without wasting provider checks and advances past them",()=>{
    const page=Array.from({length:9},(_,i)=>({id:"p"+i}));
    const linked=new Set(["p0","p1","p2","p4","p6"]);
    const batch=takeUnlinkedFaceitPage(page,linked,3);
    expect(batch.selected.map(p=>p.id)).toEqual(["p3","p5","p7"]);
    expect(batch.consumed).toBe(8);
  });
  it("consumes a fully-linked page to avoid getting stuck on the same cursor",()=>{
    const all=[{id:"a"},{id:"b"}];
    expect(takeUnlinkedFaceitPage(all,new Set(["a","b"]),6)).toEqual({
      selected:[],consumed:2,
    });
    expect(takeUnlinkedFaceitPage(all,new Set(),0)).toEqual({
      selected:[],consumed:0,
    });
  });
});
