import { describe, expect, it } from "vitest";
import { trainLearningModel,LEARNED_VERSION,learningReleaseEligible } from "./learning";
import type { EloFixture } from "./elo";

// Synthetic fixtures exist ONLY in these unit tests; the application never
// seeds fake results or exposes synthetic confidence as competitive data.
const fixtures=(count:number):EloFixture[]=>
  Array.from({length:count},(_,i)=>{
    const a="team"+(i%13),b="team"+((i*7+5)%13);
    const day=Date.parse("2025-01-01T12:00:00Z")+i*86400_000;
    return {
      id:"test-"+i,
      team1Id:a,team2Id:a===b?"other-"+i:b,
      team1Score:i%4===0?0:2,team2Score:i%4===0?2:0,
      status:"finished",scheduledAt:new Date(day).toISOString(),
    };
  });

describe("trained quantitative model",()=>{
  it("rejects historically weak accuracy even if a tolerance gate would pass",()=>{
    const weak={
      holdoutCount:115,testBrier:0.253978431,eloBrier:0.250049544,
      testLogLoss:0.70112,eloLogLoss:0.7001,
      testAccuracy:0.46087,eloAccuracy:0.50,
    };
    expect(learningReleaseEligible(weak)).toBe(false);
    expect(learningReleaseEligible({...weak,testBrier:.222,eloBrier:.24,
      testLogLoss:.62,eloLogLoss:.67,testAccuracy:.61,eloAccuracy:.55})).toBe(true);
    expect(learningReleaseEligible({...weak,holdoutCount:20,testBrier:.222,
      eloBrier:.24,testLogLoss:.62,eloLogLoss:.67,testAccuracy:.61,eloAccuracy:.55})).toBe(false);
  });
  it("refuses to train on insufficient verified history",()=>{
    expect(trainLearningModel(fixtures(80),Date.parse("2026-12-01T00:00:00Z"))).toBeNull();
  });
  it("uses chronological holdout and exposes only auditable finite parameters",()=>{
    const model=trainLearningModel(fixtures(240),Date.parse("2026-12-01T00:00:00Z"));
    expect(model?.version).toBe(LEARNED_VERSION);
    expect(model?.trainingCount).toBeGreaterThanOrEqual(150);
    expect(model?.holdoutCount).toBeGreaterThanOrEqual(40);
    expect(model?.coefficients.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(model?.testBrier)).toBe(true);
    expect(Number.isFinite(model?.testLogLoss)).toBe(true);
    expect(model?.testAccuracy===null||
      (model!.testAccuracy>=0&&model!.testAccuracy<=1)).toBe(true);
    expect(model?.eloAccuracy===null||
      (model!.eloAccuracy>=0&&model!.eloAccuracy<=1)).toBe(true);
    const projected=model?.predict("team1","team5");
    expect(projected?.probability1).toBeGreaterThan(0);
    expect(projected?.probability1).toBeLessThan(1);
  });
  it("does not train on fake future finished games",()=>{
    const future=fixtures(240).map((g,i)=>({
      ...g,scheduledAt:new Date(Date.parse("2027-01-01T00:00:00Z")+i*86400_000).toISOString(),
    }));
    expect(trainLearningModel(future,Date.parse("2026-11-02T12:00:00Z"))).toBeNull();
  });
});
