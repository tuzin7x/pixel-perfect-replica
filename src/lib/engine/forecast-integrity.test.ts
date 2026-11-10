import {describe,it,expect} from "vitest";
import {probabilitiesOnFixtureSlots,snapshotPairOrientation,snapshotTeam1Outcome,verifyForecastIntegrity} from "./forecast-integrity";
const valid={
  createdAt:"2026-11-02T10:00:00Z",
  scheduledAt:"2026-11-03T19:00:00Z",
  team1Id:"team-alpha",team2Id:"team-beta",
  snapshot:{team1Id:"team-alpha",team2Id:"team-beta",
    fixtureScheduledAt:"2026-11-03T19:00:00Z"},
};
describe("immutable model input and official fixture reconciliation",()=>{
  it("settles a correctly linked pregame forecast",()=>{
    expect(verifyForecastIntegrity(valid)).toEqual({ok:true,swapped:false});
  });
  // Owner-approved 2026-11-10: until then the swapped pair was `team_reassigned`
  // and about 5% of the finished Elo forecasts never resolved.
  it("accepts the SAME pair in swapped slots, flagged, and only that pair",()=>{
    const swapped={...valid,team1Id:"team-beta",team2Id:"team-alpha"};
    expect(verifyForecastIntegrity(swapped)).toEqual({ok:true,swapped:true});
    // A team really replaced stays refused, in either slot.
    for(const [team1Id,team2Id] of [["team-alpha","team-gamma"],["team-gamma","team-alpha"],
      ["team-gamma","team-beta"],["team-beta","team-gamma"],["team-gamma","team-delta"],
      ["team-alpha","team-alpha"],["team-beta",null],[null,"team-alpha"]])
      expect(verifyForecastIntegrity({...valid,team1Id,team2Id}))
        .toEqual({ok:false,reason:"team_reassigned"});
    // A snapshot naming one team twice is never a pair.
    expect(verifyForecastIntegrity({...valid,snapshot:{...valid.snapshot,team2Id:"team-alpha"}}))
      .toEqual({ok:false,reason:"team_reassigned"});
  });
  it("keeps every other rule for the swapped pair (kickoff, drift, recorded before the start)",()=>{
    const swapped={...valid,team1Id:"team-beta",team2Id:"team-alpha"};
    expect(verifyForecastIntegrity({...swapped,scheduledAt:"2026-11-04T19:00:00Z"}))
      .toEqual({ok:false,reason:"kickoff_changed"});
    expect(verifyForecastIntegrity({...swapped,createdAt:"2026-11-03T19:00:30Z"}))
      .toEqual({ok:false,reason:"recorded_after_kickoff"});
    expect(verifyForecastIntegrity({...swapped,scheduledAt:null}))
      .toEqual({ok:false,reason:"invalid_time"});
    expect(verifyForecastIntegrity({...swapped,scheduledAt:"2026-11-03T22:30:00Z"}))
      .toEqual({ok:true,swapped:true});
    expect(verifyForecastIntegrity({...swapped,scheduledAt:"2026-11-04T01:00:01Z"}).ok).toBe(false);
  });
  it("does not grade a changed fixture kickoff against earlier features",()=>{
    expect(verifyForecastIntegrity({...valid,
      scheduledAt:"2026-11-04T19:00:00Z"}))
      .toEqual({ok:false,reason:"kickoff_changed"});
  });
  it("rejects predictions made after kickoff even when tagged pre-match",()=>{
    expect(verifyForecastIntegrity({...valid,
      createdAt:"2026-11-03T19:00:30Z"}))
      .toEqual({ok:false,reason:"recorded_after_kickoff"});
  });
  it("refuses scoring records without immutable team IDs",()=>{
    expect(verifyForecastIntegrity({...valid,snapshot:{}}))
      .toEqual({ok:false,reason:"missing_snapshot"});
    expect(verifyForecastIntegrity({...valid,snapshot:null}))
      .toEqual({ok:false,reason:"missing_snapshot"});
  });
  it("compares timestamps as instants instead of their written timezones",()=>{
    expect(verifyForecastIntegrity({...valid,
      scheduledAt:"2026-11-03T16:00:00-03:00"})).toEqual({ok:true,swapped:false});
  });
});

describe("the recorded probability belongs to the snapshot's team 1",()=>{
  const snapshot={team1Id:"team-alpha",team2Id:"team-beta",fixtureScheduledAt:"2026-11-03T19:00:00Z"};
  it("snapshotPairOrientation: same, swapped, or not the recorded pair",()=>{
    expect(snapshotPairOrientation(snapshot,"team-alpha","team-beta")).toBe("same");
    expect(snapshotPairOrientation(snapshot,"team-beta","team-alpha")).toBe("swapped");
    expect(snapshotPairOrientation(snapshot,"team-beta","team-gamma")).toBeNull();
    expect(snapshotPairOrientation(snapshot,"team-alpha",null)).toBeNull();
    expect(snapshotPairOrientation({team1Id:"x",team2Id:"x"},"x","x")).toBeNull();
    expect(snapshotPairOrientation({},"team-alpha","team-beta")).toBeNull();
    expect(snapshotPairOrientation(null,"team-alpha","team-beta")).toBeNull();
    expect(snapshotPairOrientation([snapshot],"team-alpha","team-beta")).toBeNull();
  });
  it("snapshotTeam1Outcome: 1/0 by the snapshot, never a guess for a third team",()=>{
    expect(snapshotTeam1Outcome(snapshot,"team-alpha")).toBe(1);
    expect(snapshotTeam1Outcome(snapshot,"team-beta")).toBe(0);
    expect(snapshotTeam1Outcome(snapshot,"team-gamma")).toBeNull();
    expect(snapshotTeam1Outcome(snapshot,null)).toBeNull();
    expect(snapshotTeam1Outcome({team1Id:"team-alpha"},"team-alpha")).toBeNull();
    expect(snapshotTeam1Outcome({team1Id:"x",team2Id:"x"},"x")).toBeNull();
  });
  // Real row 5d44a79f (2026-11-07): snapshot The Last Resort 63,1% x DNK; the
  // match page showed "DNK 63,1%" after the provider swapped the slots.
  it("probabilitiesOnFixtureSlots puts each number under its own team",()=>{
    const row={team1_win_prob:"0.6311653026761107",team2_win_prob:"0.3688346973238893",
      inputs_snapshot:{team1Id:"tlr",team2Id:"dnk",fixtureScheduledAt:"2026-11-07T18:00:00+00:00"}};
    expect(probabilitiesOnFixtureSlots(row,{team1_id:"dnk",team2_id:"tlr"}))
      .toEqual({team1:0.3688346973238893,team2:0.6311653026761107});
    expect(probabilitiesOnFixtureSlots(row,{team1_id:"tlr",team2_id:"dnk"}))
      .toEqual({team1:0.6311653026761107,team2:0.3688346973238893});
    // Not the recorded pair (or no snapshot): stored order, as before.
    expect(probabilitiesOnFixtureSlots(row,{team1_id:"dnk",team2_id:"other"}))
      .toEqual({team1:0.6311653026761107,team2:0.3688346973238893});
    expect(probabilitiesOnFixtureSlots({...row,inputs_snapshot:{}},{team1_id:"dnk",team2_id:"tlr"}))
      .toEqual({team1:0.6311653026761107,team2:0.3688346973238893});
  });
});

describe("provider records the real start a few minutes later",()=>{
  const drift={createdAt:"2026-11-02T18:44:20Z",scheduledAt:"2026-11-02T19:42:28Z",
    team1Id:"a",team2Id:"b",snapshot:{team1Id:"a",team2Id:"b",fixtureScheduledAt:"2026-11-02T19:30:00+00:00"}};
  it("accepts a short forward drift for a record made before the planned start",()=>{
    expect(verifyForecastIntegrity(drift)).toEqual({ok:true,swapped:false});
  });
  it("accepts a same-day slip either way when recorded before both starts",()=>{
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T19:00:00Z"})).toEqual({ok:true,swapped:false});
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T22:31:00Z"})).toEqual({ok:true,swapped:false});
  });
  it("rejects a move above 6h, a record after the planned start, or after the earlier real start",()=>{
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-03T01:31:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T13:29:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,createdAt:"2026-11-02T19:35:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,createdAt:"2026-11-02T18:50:00Z",scheduledAt:"2026-11-02T18:45:00Z"}).ok).toBe(false);
  });
});
