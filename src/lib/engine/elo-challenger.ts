import {ELO_INITIAL,ELO_DIVISOR,ELO_RESULT_EMBARGO_MS,isResolvedMatch,type EloFixture} from "./elo";

/**
 * A sealed chronological tournament for Elo learning-rate challengers.
 * 60% training history, 20% validation to choose K, and the LAST 20%
 * as untouched test results. Each feature snapshot excludes results from
 * matches started in the prior 24 hours. Odds are never used.
 * This is research only, not a promoted model or a recorded pregame pick.
 */
export const ELO_CHALLENGER_K=[12,24,36] as const;
export type FormatGroup="BO1"|"BO3"|"BO5"|"other";
export type FormatScore={format:FormatGroup;count:number;baselineAccuracy:number|null;challengerAccuracy:number|null;baselineBrier:number|null;challengerBrier:number|null};
export type ChallengerReport={
  chosenK:number;baselineK:24;
  trainFixtures:number;validationCount:number;testCount:number;
  validationBrier:number|null;
  baselineValidationBrier:number|null;
  testBrier:number|null;baselineTestBrier:number|null;
  testAccuracy:number|null;baselineTestAccuracy:number|null;
  brierImprovement:number|null;improvementLower95:number|null;
  evidencePassed:boolean;reason:string;byFormat:FormatScore[];
};
type Snapshot={id:string;p:number;y:0|1;format:FormatGroup};
type Stage={validation:Snapshot[];test:Snapshot[]};
const minHistory=50;
const group=(f:EloFixture):FormatGroup=>
 f.format==="BO1"?"BO1":f.format==="BO3"?"BO3":f.format==="BO5"?"BO5":"other";
const brier=(rows:Snapshot[])=>rows.length
  ?rows.reduce((sum,r)=>sum+(r.p-r.y)**2,0)/rows.length:null;
const accuracy=(rows:Snapshot[])=>rows.length
  ?rows.filter(r=>(r.p>=.5?1:0)===r.y).length/rows.length:null;

export function compareChronologicalElo(fixtures:EloFixture[],now=Date.now()):ChallengerReport{
  const games=fixtures.filter(isResolvedMatch)
    .filter(m=>Number.isFinite(Date.parse(m.scheduledAt!))&&
      Date.parse(m.scheduledAt!)+ELO_RESULT_EMBARGO_MS<=now)
    .sort((a,b)=>a.scheduledAt!.localeCompare(b.scheduledAt!)||a.id.localeCompare(b.id));
  const splitTrain=Math.floor(games.length*.6);
  const splitTest=Math.floor(games.length*.8);
  const evaluate=(k:number):Stage=>{
    const ratings=new Map<string,{rating:number;games:number}>();
    const get=(id:string)=>{
      let t=ratings.get(id);
      if(!t){t={rating:ELO_INITIAL,games:0};ratings.set(id,t);}
      return t;
    };
    let maturedCount=0;
    const pending:EloFixture[]=[];
    const update=(m:EloFixture)=>{
      const a=get(m.team1Id!),b=get(m.team2Id!);
      const p=1/(1+10**((b.rating-a.rating)/ELO_DIVISOR));
      const y=m.team1Score!>m.team2Score!?1:0;
      const change=k*(y-p);
      a.rating+=change;b.rating-=change;
      a.games++;b.games++;maturedCount++;
    };
    const validation:Snapshot[]=[],test:Snapshot[]=[];
    for(let i=0;i<games.length;i++){
      const m=games[i]!;
      const at=Date.parse(m.scheduledAt!);
      while(pending.length &&
        Date.parse(pending[0]!.scheduledAt!)+ELO_RESULT_EMBARGO_MS<=at){
        update(pending.shift()!);
      }
      const a=get(m.team1Id!),b=get(m.team2Id!);
      if(i>=splitTrain&&maturedCount>=minHistory&&a.games>=5&&b.games>=5){
        const p=1/(1+10**((b.rating-a.rating)/ELO_DIVISOR));
        const row:Snapshot={id:m.id,p,y:(m.team1Score!>m.team2Score!?1:0),
          format:group(m)};
        (i<splitTest?validation:test).push(row);
      }
      pending.push(m);
    }
    return {validation,test};
  };
  const baseline=evaluate(24);
  const results=ELO_CHALLENGER_K.map(k=>({k,stage:k===24?baseline:evaluate(k)}));
  const baselineValidationBrier=brier(baseline.validation);
  // No candidate is selected when validation is too small.
  const eligible=baseline.validation.length>=25?results:[results[1]!];
  const winner=eligible.slice().sort((a,b)=>
    (brier(a.stage.validation)??Infinity)-(brier(b.stage.validation)??Infinity)
    ||Math.abs(a.k-24)-Math.abs(b.k-24))[0]!;
  const test=winner.stage.test,control=baseline.test;
  // K changes ratings only, not game inclusion. Align by game id as defense.
  const comparison=new Map(control.map(r=>[r.id,r]));
  const pairs=test.flatMap(row=>{
    const base=comparison.get(row.id);
    return base?[{row,base}]:[];
  });
  const differences=pairs.map(({base,row})=>
    (base.p-base.y)**2-(row.p-row.y)**2);
  const mean=differences.length?differences.reduce((a,b)=>a+b,0)/differences.length:null;
  const variance=mean===null||differences.length<2?null:
    differences.reduce((a,d)=>a+(d-mean)**2,0)/(differences.length-1);
  const lower95=mean!==null&&variance!==null
    ?mean-1.96*Math.sqrt(variance/differences.length):null;
  const candidateAccuracy=accuracy(test);
  const baselineAccuracy=accuracy(control);
  // A sealed test must demonstrate a clear gain before changing the
  // champion. Selection NEVER uses the test partition.
  const passed=winner.k!==24&&pairs.length>=60&&mean!==null&&mean>=.003&&
    lower95!==null&&lower95>0&&candidateAccuracy!==null&&
    baselineAccuracy!==null&&candidateAccuracy>=baselineAccuracy;
  const reason=baseline.validation.length<25
    ?"Amostra de validação insuficiente para escolher parâmetros."
    :winner.k===24?"Elo K=24 continua superior ou empatado na validação."
    :pairs.length<60?"Teste final insuficiente: exige 60 confrontos maduros com histórico por equipe."
    :passed?"Modelo concorrente superou Elo no teste lacrado; ainda não foi promovido."
    :"Concorrente não comprovou melhora estatística no teste lacrado.";
  const byFormat:FormatScore[]=(["BO1","BO3","BO5","other"] as const).map(format=>{
    const a=test.filter(x=>x.format===format);
    const b=control.filter(x=>x.format===format);
    return {format,count:a.length,challengerAccuracy:accuracy(a),
      baselineAccuracy:accuracy(b),challengerBrier:brier(a),
      baselineBrier:brier(b)};
  });
  return {chosenK:winner.k,baselineK:24,trainFixtures:splitTrain,
    validationCount:baseline.validation.length,testCount:pairs.length,
    validationBrier:brier(winner.stage.validation),
    baselineValidationBrier,testBrier:brier(test),
    baselineTestBrier:brier(control),testAccuracy:candidateAccuracy,
    baselineTestAccuracy:baselineAccuracy,brierImprovement:mean,
    improvementLower95:lower95,evidencePassed:passed,reason,byFormat};
}
