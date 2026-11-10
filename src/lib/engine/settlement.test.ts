import {describe,expect,it} from "vitest";
import {officialWinner,pickSettlementDecision,predictionResolution,staleJobIds,STALE_JOB_MS} from "./settlement";

const m=(o:Partial<Parameters<typeof officialWinner>[0] & object>={})=>({
  status:"finished",format:"bo3",scheduled_at:"2026-11-02T19:30:00Z",team1_id:"A",team2_id:"B",
  team1_score:2,team2_score:1,...o,
});
const pick={predicted_team_id:"A",team1_id:"A",team2_id:"B",
  scheduled_at:"2026-11-02T19:30:00Z",created_at:"2026-11-02T18:44:20Z"};

describe("officialWinner",()=>{
  it("BO1 1-0, BO3 2-1, BO5 3-2 and team2 wins",()=>{
    expect(officialWinner(m({format:"bo1",team1_score:1,team2_score:0}))).toBe("A");
    expect(officialWinner(m({team1_score:2,team2_score:1}))).toBe("A");
    expect(officialWinner(m({format:"bo5",team1_score:2,team2_score:3}))).toBe("B");
    expect(officialWinner(m({format:"bo1",team1_score:0,team2_score:1}))).toBe("B");
  });
  it("rejects incomplete, impossible and negative final scores",()=>{
    expect(officialWinner(m({team1_score:1,team2_score:0}))).toBeNull();
    expect(officialWinner(m({format:"bo5",team1_score:2,team2_score:1}))).toBeNull();
    expect(officialWinner(m({team1_score:3,team2_score:1}))).toBeNull();
    expect(officialWinner(m({team1_score:0,team2_score:-1}))).toBeNull();
  });
  it("never from a live/partial score, a tie or missing teams",()=>{
    expect(officialWinner(m({status:"live"}))).toBeNull();
    expect(officialWinner(m({team1_score:1,team2_score:1}))).toBeNull();
    expect(officialWinner(m({team2_id:null}))).toBeNull();
    expect(officialWinner(m({team1_score:null}))).toBeNull();
  });
});

describe("pickSettlementDecision",()=>{
  it("settles on the official winner",()=>{
    expect(pickSettlementDecision(pick,m())).toEqual({action:"settle",winnerTeamId:"A"});
  });
  it("short forward kickoff drift (real start) still settles",()=>{
    expect(pickSettlementDecision(pick,m({format:"bo1",scheduled_at:"2026-11-02T19:42:28Z",team1_score:0,team2_score:1})))
      .toEqual({action:"settle",winnerTeamId:"B"});
  });
  it("a same-day slip either way settles when recorded before both starts",()=>{
    // Real 2026-11-07 case: planned 18:00, PandaScore start 17:58:29.
    expect(pickSettlementDecision(pick,m({scheduled_at:"2026-11-02T19:28:29Z"})))
      .toEqual({action:"settle",winnerTeamId:"A"});
    // Real 2026-11-06 case: planned 12:00, started 15:47:42 (delayed day).
    expect(pickSettlementDecision(pick,m({scheduled_at:"2026-11-02T23:17:42Z"})))
      .toEqual({action:"settle",winnerTeamId:"A"});
    // Started before the record was made: never scored.
    expect(pickSettlementDecision(pick,m({scheduled_at:"2026-11-02T18:40:00Z"})))
      .toEqual({action:"void",reason:"kickoff_changed"});
  });
  it("a move beyond 6h waits while the fixture has not started (temporary reschedules)",()=>{
    expect(pickSettlementDecision(pick,m({status:"upcoming",scheduled_at:"2026-11-03T02:00:00Z",team1_score:null,team2_score:null})))
      .toEqual({action:"wait",reason:"kickoff_pending"});
    expect(pickSettlementDecision(pick,m({status:"postponed",scheduled_at:"2026-11-04T19:30:00Z",team1_score:null,team2_score:null})))
      .toEqual({action:"wait",reason:"kickoff_pending"});
    // A provider "running" can be false (2026-11-09: live, then back to postponed): still waits.
    expect(pickSettlementDecision(pick,m({status:"live",scheduled_at:"2026-11-03T02:00:00Z",team1_score:null,team2_score:null})))
      .toEqual({action:"wait",reason:"kickoff_pending"});
    // Once it really finished that far away, it is a different fixture time: void.
    expect(pickSettlementDecision(pick,m({status:"finished",scheduled_at:"2026-11-03T02:00:00Z"})))
      .toEqual({action:"void",reason:"kickoff_changed"});
  });
  it("an earlier start waits for the final result while live",()=>{
    expect(pickSettlementDecision(pick,m({status:"live",scheduled_at:"2026-11-02T19:10:00Z",
      team1_score:1,team2_score:0})).action).toBe("wait");
  });
  it("postponed with the same kickoff waits; never a loss or void",()=>{
    expect(pickSettlementDecision(pick,m({status:"postponed",team1_score:null,team2_score:null})).action).toBe("wait");
  });
  it("waits through an unannounced postponement until the same fixture finishes",()=>{
    expect(pickSettlementDecision(pick,m({status:"postponed",scheduled_at:null,
      team1_score:null,team2_score:null})))
      .toEqual({action:"wait",reason:"postponed_unknown_kickoff"});
    expect(pickSettlementDecision(pick,m({scheduled_at:"2026-11-02T19:45:00Z"})))
      .toEqual({action:"settle",winnerTeamId:"A"});
  });
  it("voids when the opponent is replaced even if the selected team remains",()=>{
    expect(pickSettlementDecision(pick,m({team2_id:"C"})))
      .toEqual({action:"void",reason:"team_reassigned"});
  });
  it("preserves team identity when only the provider slots are swapped",()=>{
    expect(pickSettlementDecision(pick,m({team1_id:"B",team2_id:"A",team1_score:1,team2_score:2})))
      .toEqual({action:"settle",winnerTeamId:"A"});
  });
  it("does not invent the opponent identity of a legacy pick",()=>{
    expect(pickSettlementDecision({...pick,team2_id:undefined},m()))
      .toEqual({action:"wait",reason:"missing_identity"});
  });
  it("cancelled -> void; real reschedule -> void; team swap -> void",()=>{
    expect(pickSettlementDecision(pick,m({status:"cancelled"})).action).toBe("void");
    expect(pickSettlementDecision(pick,m({scheduled_at:"2026-11-04T19:30:00Z"}))).toEqual({action:"void",reason:"kickoff_changed"});
    expect(pickSettlementDecision(pick,m({team1_id:"C"}))).toEqual({action:"void",reason:"team_reassigned"});
  });
  it("live partial score waits",()=>{
    expect(pickSettlementDecision(pick,m({status:"live"})).action).toBe("wait");
  });
});

describe("predictionResolution",()=>{
  const row={created_at:"2026-11-02T18:44:20.311549+00:00",team1_win_prob:0.55,
    inputs_snapshot:{team1Id:"A",team2Id:"B",fixtureScheduledAt:"2026-11-02T19:30:00+00:00"}};
  it("resolves the real BO1 0-1 case moved from 19:30 to 19:42:28",()=>{
    expect(predictionResolution(row,m({format:"bo1",scheduled_at:"2026-11-02T19:42:28+00:00",team1_score:0,team2_score:1})))
      .toEqual({ok:true,winnerTeamId:"B",outcome:0});
  });
  it("rejects a record made after kickoff and a really replaced team",()=>{
    expect(predictionResolution({...row,created_at:"2026-11-02T19:31:00Z"},m()).ok).toBe(false);
    expect(predictionResolution(row,m({team2_id:"C"}))).toEqual({ok:false,reason:"team_reassigned"});
    expect(predictionResolution(row,m({team1_id:"C",team2_id:"A"}))).toEqual({ok:false,reason:"team_reassigned"});
  });
  // Until 2026-11-10 the swapped pair was `team_reassigned` (10 rows never resolved).
  it("same pair in swapped slots resolves with the outcome of the SNAPSHOT's team 1",()=>{
    // Slot 1 (B) wins 2-1: the snapshot's team 1 (A, p = 0.55) lost.
    expect(predictionResolution(row,m({team1_id:"B",team2_id:"A"})))
      .toEqual({ok:true,winnerTeamId:"B",outcome:0});
    // Slot 2 (A) wins 1-2: the snapshot's team 1 won.
    expect(predictionResolution(row,m({team1_id:"B",team2_id:"A",team1_score:1,team2_score:2})))
      .toEqual({ok:true,winnerTeamId:"A",outcome:1});
    // The other rules still apply to the swapped pair.
    expect(predictionResolution(row,m({team1_id:"B",team2_id:"A",scheduled_at:"2026-11-03T19:30:00Z"})))
      .toEqual({ok:false,reason:"kickoff_changed"});
    expect(predictionResolution({...row,created_at:"2026-11-02T19:31:00Z"},m({team1_id:"B",team2_id:"A"})))
      .toEqual({ok:false,reason:"recorded_after_kickoff"});
  });
  it("no official result -> not resolved",()=>{
    expect(predictionResolution(row,m({status:"live"}))).toEqual({ok:false,reason:"no_official_result"});
  });
});

describe("staleJobIds",()=>{
  it("only running jobs older than the timeout",()=>{
    const now=Date.parse("2026-11-03T02:00:00Z");
    const rows=[
      {id:"old",status:"running",started_at:new Date(now-STALE_JOB_MS-1).toISOString()},
      {id:"fresh",status:"running",started_at:new Date(now-60_000).toISOString()},
      {id:"done",status:"success",started_at:"2026-11-01T00:00:00Z"},
    ];
    expect(staleJobIds(rows,now)).toEqual(["old"]);
  });
});
