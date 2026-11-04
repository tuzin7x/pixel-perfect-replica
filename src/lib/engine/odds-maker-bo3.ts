import type {ChallengerReport} from "./elo-challenger";

/** Independent of market prices. This is a NEW version, not retroactive
 * certification of the Elo v1 forecasts awaiting prospective outcomes.
 *
 * A predeclared Elo K=24 baseline is scored on the LAST chronological 20%
 * of historical CS2 fixtures. Validation/parameter research uses the preceding
 * 20%; those samples cannot count in the final format-specific audit.
 * A retrospective test is not a guarantee of live, prospective profitability.
 */
export const ODDSMAKER_BO3_VERSION="elo-bo3-chronological-v1";
export const ODDSMAKER_BO3_METHOD="fixed_elo_k24_chronological_60_20_20_embargo24h";
export const ODDSMAKER_BO3_MIN_N=200;
export const ODDSMAKER_BO3_MAX_BRIER=.24;
export type OddsMakerBo3Audit={
  method:typeof ODDSMAKER_BO3_METHOD;
  format:"BO3";
  testCount:number;correct:number;
  testBrier:number|null;testAccuracy:number|null;
  wilsonLower:number|null;eligible:boolean;reason:string;
};
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);

/** Wilson lower 95% bound, guarding against tiny winning streaks. */
export function oddsMakerWilsonLower(correct:number,n:number):number|null{
  if(!Number.isInteger(n)||n<=0||!Number.isInteger(correct)||
    correct<0||correct>n)return null;
  const p=correct/n,z=1.959963984540054,z2=z*z;
  return (p+z2/(2*n)-z*Math.sqrt(p*(1-p)/n+z2/(4*n*n)))/
    (1+z2/n);
}

export function validateBo3Evidence(value:{
  method?:unknown;format?:unknown;testCount?:unknown;
  correct?:unknown;testBrier?:unknown;
},matchFormat:unknown):boolean{
  const {method,format,testCount,correct,testBrier}=value;
  if(method!==ODDSMAKER_BO3_METHOD||format!=="BO3"||
    typeof matchFormat!=="string"||matchFormat.toUpperCase()!=="BO3"||
    !Number.isInteger(testCount)||!Number.isInteger(correct)||
    !finite(testCount)||!finite(correct)||!finite(testBrier)||
    testCount<ODDSMAKER_BO3_MIN_N||correct<0||correct>testCount||
    testBrier<0||testBrier>ODDSMAKER_BO3_MAX_BRIER)return false;
  const lower=oddsMakerWilsonLower(correct,testCount);
  return lower!==null&&lower>.5;
}

export function certifyBo3Elo(report:ChallengerReport):OddsMakerBo3Audit{
  const bo3=report.byFormat.find(f=>f.format==="BO3");
  const testCount=bo3?.count??0;
  const rawAccuracy=bo3?.baselineAccuracy;
  const testBrier=bo3?.baselineBrier??null;
  const correct=finite(rawAccuracy)&&testCount>0?
    Math.round(rawAccuracy*testCount):0;
  const testAccuracy=finite(rawAccuracy)?rawAccuracy:null;
  const wilsonLower=oddsMakerWilsonLower(correct,testCount);
  const sufficientSplit=report.trainFixtures>=500&&
    report.validationCount>=80&&report.testCount>=testCount&&
    report.baselineK===24;
  const eligible=sufficientSplit&&testAccuracy!==null&&
    Math.abs(testAccuracy-correct/testCount)<1e-9&&
    validateBo3Evidence({method:ODDSMAKER_BO3_METHOD,format:"BO3",
      testCount,correct,testBrier},"BO3");
  return {method:ODDSMAKER_BO3_METHOD,format:"BO3",testCount,correct,
    testBrier,testAccuracy,wilsonLower,eligible,
    reason:eligible?"Elo K=24 validado em holdout cronológico BO3; validação retrospectiva, não prospectiva.":
      !sufficientSplit?"Histórico/splits insuficientes para validar BO3.":
      "Holdout BO3 não comprovou calibração e acerto acima do acaso."};
}
