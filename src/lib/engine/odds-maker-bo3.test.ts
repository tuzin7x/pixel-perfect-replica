import {describe,it,expect} from "vitest";
import {certifyBo3Elo,validateBo3Evidence,oddsMakerWilsonLower,ODDSMAKER_BO3_METHOD} from "./odds-maker-bo3";
import type {ChallengerReport} from "./elo-challenger";
const data=(n=376,correct=230,brier=.235):ChallengerReport=>({
 chosenK:24,baselineK:24,trainFixtures:1500,validationCount:250,
 testCount:n,validationBrier:.24,baselineValidationBrier:.24,
 testBrier:brier,baselineTestBrier:brier,
 testAccuracy:correct/n,baselineTestAccuracy:correct/n,
 brierImprovement:0,improvementLower95:0,evidencePassed:false,reason:"",
 byFormat:[{format:"BO3",count:n,baselineAccuracy:correct/n,
   challengerAccuracy:correct/n,baselineBrier:brier,challengerBrier:brier}],
});
describe("BO3 independent chronological odds-maker certification",()=>{
 it("approves strong sufficiently large BO3 holdout",()=>{
  const a=certifyBo3Elo(data());
  expect(a.eligible).toBe(true);
  expect(a.wilsonLower).toBeGreaterThan(.5);
  const proof={method:ODDSMAKER_BO3_METHOD,format:"BO3",
    testCount:a.testCount,correct:a.correct,testBrier:a.testBrier};
  expect(validateBo3Evidence(proof,"BO3")).toBe(true);
  expect(validateBo3Evidence(proof,"BO1")).toBe(false);
  expect(validateBo3Evidence({...proof,method:"elo-series-v1"},"BO3")).toBe(false);
 });
 it("calculates standard 95% Wilson lower bound without pessimistic denominator bug",()=>{
  expect(oddsMakerWilsonLower(229,376)).toBeCloseTo(.55885518752656,10);
  expect(oddsMakerWilsonLower(0,0)).toBeNull();
  expect(oddsMakerWilsonLower(377,376)).toBeNull();
 });
 it("rejects missing or unreliable chronological evidence",()=>{
  expect(certifyBo3Elo(data(50,38,.2)).eligible).toBe(false);
  expect(certifyBo3Elo(data(376,230,.25)).eligible).toBe(false);
  expect(certifyBo3Elo(data(376,185,.22)).eligible).toBe(false);
  expect(certifyBo3Elo({...data(),validationCount:10}).eligible).toBe(false);
  expect(validateBo3Evidence({method:ODDSMAKER_BO3_METHOD,format:"BO3",
    testCount:376,correct:377,testBrier:.20},"BO3")).toBe(false);
 });
});
