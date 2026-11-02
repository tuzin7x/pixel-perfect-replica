import {describe,it,expect} from "vitest";
import {gradeAiReliability,scorePredictions,type ReliabilityInputs} from "./reliability-grade";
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
