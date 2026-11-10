import {describe,it,expect} from "vitest";
import {auditResolvedForecast,gradeAiReliability,scorePredictions,type ReliabilityInputs} from "./reliability-grade";
const now=Date.parse("2026-11-02T22:00:00Z");
const base:ReliabilityInputs={
  now,lastSyncAt:null,lastSyncStatus:null,recentSyncSuccesses:0,
  lastAgentAt:null,lastAgentStatus:null,
  faceitLinked:0,faceitSnapshots:0,awpyAttested:0,
  faceitSamples:0,awpySamples:0,enrichedEligible:false,
  aiPicks:0,aiSettled:0,historyViolations:0,stalePending:0,
  scoredPredictions:[],
};
const dated=(y:0|1,p=.7,elo=.55)=>({
  outcome:y,probability:p,eloProbability:elo,
  createdAt:"2026-10-01T10:00:00Z",scheduledAt:"2026-10-01T11:00:00Z",
});
describe("four reliability pillars fail closed",()=>{
  it("does not classify empty datasets as highly reliable",()=>{
    const r=gradeAiReliability(base);
    expect(r.software.grade).toBe("blocked");
    expect(r.predictions.grade).toBe("blocked");
    expect(r.sources.grade).toBe("blocked");
    expect(r.history.grade).toBe("blocked");
    expect(r.accuracy).toBeNull();
  });
  it("refuses post-kickoff or corrupt historical forecasts",()=>{
    const x=scorePredictions([
      dated(1),{...dated(0),createdAt:"2026-10-02T12:00:00Z"},
      {...dated(0),probability:NaN},
    ]);
    expect(x.count).toBe(1);
    expect(x.pairedLower95).toBeNull();
  });
  it("requires paired prospective advantage and actual calibration",()=>{
    const records=Array.from({length:300},(_,i)=>dated(i%10<7?1:0));
    const all=gradeAiReliability({
      ...base,lastSyncAt:new Date(now-15*60_000).toISOString(),
      lastSyncStatus:"success",recentSyncSuccesses:3,
      lastAgentAt:new Date(now-60*60_000).toISOString(),
      lastAgentStatus:"success",faceitLinked:40,faceitSnapshots:500,
      awpyAttested:100,faceitSamples:300,awpySamples:150,
      enrichedEligible:true,aiPicks:300,aiSettled:300,
      scoredPredictions:records,
    });
    expect(all.software.grade).toBe("high");
    expect(all.predictions.grade).toBe("high");
    expect(all.sources.grade).toBe("high");
    expect(all.history.grade).toBe("high");
    expect(all.accuracy).toBe(.7);
    expect(all.calibrationError).toBeCloseTo(0);
  });
  it("identifies history violations regardless of sample size",()=>{
    const report=gradeAiReliability({...base,aiPicks:300,
      aiSettled:200,historyViolations:1});
    expect(report.history.grade).toBe("blocked");
  });
  it("does not certify sources based solely on many FACEIT API requests",()=>{
    expect(gradeAiReliability({...base,
      faceitSnapshots:3000,faceitLinked:50,awpyAttested:0,
      enrichedEligible:false}).sources.grade).toBe("developing");
  });
});

// The audit used to read the outcome from the fixture's slot 1; a provider swap
// of the same two teams was a "history violation" and, once accepted, would
// have been scored inverted.
describe("auditResolvedForecast follows the snapshot's team 1",()=>{
  const forecast={created_at:"2026-11-07T16:52:10.664487+00:00",team1_win_prob:"0.6311653026761107",
    actual_winner_team_id:"tlr",
    inputs_snapshot:{team1Id:"tlr",team2Id:"dnk",fixtureScheduledAt:"2026-11-07T18:00:00+00:00",
      team1Rating:1560,team2Rating:1466}};
  const fixture={scheduled_at:"2026-11-07T17:58:29+00:00",status:"finished",
    team1_id:"dnk",team2_id:"tlr",team1_score:1,team2_score:2};
  it("swapped pair: the snapshot's team 1 won from slot 2 -> outcome 1",()=>{
    const row=auditResolvedForecast(forecast,fixture);
    expect(row).toMatchObject({probability:0.6311653026761107,outcome:1,
      createdAt:forecast.created_at,scheduledAt:fixture.scheduled_at});
    // Elo baseline in the same (snapshot) orientation: 1560 vs 1466 favours team 1.
    expect(row!.eloProbability).toBeGreaterThan(.5);
    // Slot 1 (the snapshot's team 2) wins instead: outcome 0.
    expect(auditResolvedForecast({...forecast,actual_winner_team_id:"dnk"},
      {...fixture,team1_score:2,team2_score:0})?.outcome).toBe(0);
  });
  it("same order is unchanged and the violations stay violations",()=>{
    const same={...fixture,team1_id:"tlr",team2_id:"dnk",team1_score:2,team2_score:1};
    expect(auditResolvedForecast(forecast,same)?.outcome).toBe(1);
    expect(auditResolvedForecast(forecast,null)).toBeNull();
    expect(auditResolvedForecast(forecast,{...fixture,team1_id:"other"})).toBeNull();
    expect(auditResolvedForecast({...forecast,actual_winner_team_id:"dnk"},fixture)).toBeNull();
    expect(auditResolvedForecast(forecast,{...fixture,status:"live"})).toBeNull();
    expect(auditResolvedForecast(forecast,{...fixture,scheduled_at:"2026-11-09T18:00:00+00:00"})).toBeNull();
    expect(auditResolvedForecast({...forecast,team1_win_prob:1},fixture)).toBeNull();
    expect(auditResolvedForecast({...forecast,
      inputs_snapshot:{...forecast.inputs_snapshot,team1Rating:"x"}},fixture)).toBeNull();
  });
});
