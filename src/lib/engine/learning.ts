import { ELO_INITIAL, ELO_K, ELO_RESULT_EMBARGO_MS, eloProbability, isResolvedMatch, type EloFixture } from "./elo";
import { accuracy, brierScore, logLoss, type Resolved } from "./metrics";

export const LEARNED_VERSION = "logit-elo-form-v1";
const MIN_TRAIN = 150;
const MIN_TEST = 40;
const HOURS_24 = ELO_RESULT_EMBARGO_MS;
type Features = [number,number,number];
type LearningSample = { features:Features; outcome:0|1; eloProbability:number; at:number };
type FormTeam = {rating:number;games:number;recent:Array<0|1>};
export type LearnedModel = {
  version:typeof LEARNED_VERSION;
  trainedAt:string;
  trainedThrough:string;
  trainingCount:number;
  holdoutCount:number;
  testBrier:number;
  testLogLoss:number;
  testAccuracy:number|null;
  eloAccuracy:number|null;
  eloBrier:number;
  eloLogLoss:number;
  coefficients:Features;
  eligible:boolean;
  /** Current-state estimates. These use only results matured by the 24h embargo. */
  predict:(team1Id:string,team2Id:string)=>{probability1:number;team1Games:number;team2Games:number};
};

/**
 * Deployment gate is stricter than "within tolerance": a model must beat
 * the Elo control on chronological calibration AND measured accuracy.
 * With weak or absent evidence the model stays in draft, never active.
 */
export function learningReleaseEligible(x:{
  holdoutCount:number;testBrier:number;eloBrier:number;
  testLogLoss:number;eloLogLoss:number;
  testAccuracy:number|null;eloAccuracy:number|null;
}):boolean{
  return x.holdoutCount>=80&&
    Number.isFinite(x.testBrier)&&Number.isFinite(x.eloBrier)&&
    Number.isFinite(x.testLogLoss)&&Number.isFinite(x.eloLogLoss)&&
    x.testBrier<=.245&&x.testBrier<=x.eloBrier-.002&&
    x.testLogLoss<x.eloLogLoss&&
    x.testAccuracy!==null&&x.eloAccuracy!==null&&
    Number.isFinite(x.testAccuracy)&&Number.isFinite(x.eloAccuracy)&&
    x.testAccuracy>=.54&&x.testAccuracy>=x.eloAccuracy;
}

const sigmoid=(x:number)=>1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
const dot=(w:Features,x:Features)=>w[0]*x[0]+w[1]*x[1]+w[2]*x[2];
const fresh=():FormTeam=>({rating:ELO_INITIAL,games:0,recent:[]});
const current=(map:Map<string,FormTeam>,id:string):FormTeam=>{
  let team=map.get(id);
  if(!team){team=fresh();map.set(id,team)}
  return team;
};
const form=(t:FormTeam)=>t.recent.length?t.recent.reduce<number>((a,b)=>a+b,0)/t.recent.length:.5;
const features=(a:FormTeam,b:FormTeam):Features=>[
  1,(a.rating-b.rating)/400,form(a)-form(b),
];
function fit(samples:LearningSample[]):Features {
  // Regularized logistic regression, deterministic full-batch gradient descent.
  // No odds, external models or in-play observations are inputs.
  let weights:Features=[0,Math.log(10),0];
  const penalty=.04;
  for(let epoch=0;epoch<400;epoch++){
    const gradient:Features=[0,penalty*weights[1],penalty*weights[2]];
    for(const item of samples){
      const residual=sigmoid(dot(weights,item.features))-item.outcome;
      gradient[0]+=residual*item.features[0];
      gradient[1]+=residual*item.features[1];
      gradient[2]+=residual*item.features[2];
    }
    const scale=0.3/samples.length;
    weights=[
      Math.max(-2,Math.min(2,weights[0]-scale*gradient[0])),
      Math.max(-8,Math.min(8,weights[1]-scale*gradient[1])),
      Math.max(-8,Math.min(8,weights[2]-scale*gradient[2])),
    ];
  }
  return weights;
}

/**
 * Strict walk-forward feature construction with 24h embargo.
 * For a fixture at T, only results scheduled at/before T-24h
 * can affect ratings or recent form. The current prediction
 * similarly excludes games newer than 24h.
 *
 * Uses the last 25% as a holdout. The deployment model is refitted
 * on all observed games only if the holdout was not worse than Elo.
 */
export function trainLearningModel(fixtures:EloFixture[],now=Date.now()):LearnedModel|null {
  const games=fixtures.filter(isResolvedMatch)
    .filter(m=>Number.isFinite(Date.parse(m.scheduledAt!)) &&
      Date.parse(m.scheduledAt!)+HOURS_24<=now)
    .sort((a,b)=>(a.scheduledAt??"").localeCompare(b.scheduledAt??"")||a.id.localeCompare(b.id));
  if(games.length<MIN_TRAIN+MIN_TEST)return null;
  const teams=new Map<string,FormTeam>();
  const matured:EloFixture[]=[];
  const update=(m:EloFixture)=>{
    const a=current(teams,m.team1Id!),b=current(teams,m.team2Id!);
    const p=eloProbability(a.rating,b.rating);
    const winA=m.team1Score!>m.team2Score!?1:0;
    const delta=ELO_K*(winA-p);
    a.rating+=delta;b.rating-=delta;
    a.games++;b.games++;
    a.recent.push(winA as 0|1);b.recent.push((1-winA) as 0|1);
    if(a.recent.length>10)a.recent.shift();
    if(b.recent.length>10)b.recent.shift();
  };
  const samples:LearningSample[]=[];
  for(const m of games){
    const at=Date.parse(m.scheduledAt!);
    while(matured.length && Date.parse(matured[0]!.scheduledAt!)+HOURS_24<=at){
      update(matured.shift()!);
    }
    const a=current(teams,m.team1Id!),b=current(teams,m.team2Id!);
    samples.push({
      features:features(a,b),
      outcome:(m.team1Score!>m.team2Score!?1:0),
      eloProbability:eloProbability(a.rating,b.rating),
      at,
    });
    matured.push(m);
  }
  // Training is over and the current fixture may be many days later.
  while(matured.length&&Date.parse(matured[0]!.scheduledAt!)+HOURS_24<=now){
    update(matured.shift()!);
  }
  if(samples.length<MIN_TRAIN+MIN_TEST)return null;
  const split=Math.max(MIN_TRAIN,Math.floor(samples.length*.75));
  const holdout=samples.slice(split);
  if(holdout.length<MIN_TEST)return null;
  const holdoutWeights=fit(samples.slice(0,split));
  const tested:Resolved[]=holdout.map(s=>({p:sigmoid(dot(holdoutWeights,s.features)),outcome:s.outcome}));
  const baseline:Resolved[]=holdout.map(s=>({p:s.eloProbability,outcome:s.outcome}));
  const testBrier=brierScore(tested),testLogLoss=logLoss(tested);
  const eloBrier=brierScore(baseline),eloLogLoss=logLoss(baseline);
  const rawTestAccuracy=accuracy(tested),rawEloAccuracy=accuracy(baseline);
  const testAccuracy=Number.isFinite(rawTestAccuracy)?rawTestAccuracy:null;
  const eloAccuracy=Number.isFinite(rawEloAccuracy)?rawEloAccuracy:null;
  const eligible=learningReleaseEligible({
    holdoutCount:holdout.length,testBrier,eloBrier,testLogLoss,eloLogLoss,
    testAccuracy,eloAccuracy,
  });
  const weights=fit(samples);
  const recent=games[games.length-1]!.scheduledAt!;
  return {
    version:LEARNED_VERSION,trainedAt:new Date(now).toISOString(),
    trainedThrough:recent,trainingCount:split,holdoutCount:holdout.length,
    testBrier,testLogLoss,testAccuracy,eloAccuracy,eloBrier,eloLogLoss,
    coefficients:weights,eligible,
    predict:(aId,bId)=>{
      const a=teams.get(aId)??fresh(),b=teams.get(bId)??fresh();
      return {
        probability1:sigmoid(dot(weights,features(a,b))),
        team1Games:a.games,team2Games:b.games,
      };
    },
  };
}
