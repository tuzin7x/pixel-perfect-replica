import {ELO_INITIAL,ELO_K,ELO_RESULT_EMBARGO_MS,eloProbability,isResolvedMatch,
  type EloFixture} from "./elo";

/** A feature exists only after its source was actually observed, not after a
 * retroactive claim about an earlier fixture. The embargo is applied to BOTH
 * competitive results and third-party evidence. */
export const ENRICHED_MODEL_VERSION="cs2-enriched-evidence-v2";
export type FaceitTeamEvidence={
  teamId:string;observedAt:string;matchesPlayed:number;winRate:number;
  sourceKind?:"faceit_team"|"player_roster_average";
};
export type AwpyTeamEvidence={
  teamId:string;observedAt:string;sourceMatchAt:string;adr:number;kast:number|null;
};
type Feature=[number,number,number,number,number,number];
type Item={at:number;features:Feature;formFeatures:Feature;team1Id:string;team2Id:string;
  y:0|1;elo:number;hasFaceit:boolean;hasAwpy:boolean};
const sigmoid=(v:number)=>1/(1+Math.exp(-Math.max(-25,Math.min(25,v))));
const dot=(a:Feature,b:Feature)=>a.reduce((s,w,i)=>s+w*b[i]!,0);
const brier=(rows:Array<{p:number;y:0|1}>)=>
  rows.reduce((sum,r)=>sum+(r.p-r.y)**2,0)/rows.length;
const loss=(rows:Array<{p:number;y:0|1}>)=>
  rows.reduce((sum,r)=>sum-(r.y*Math.log(Math.max(1e-8,r.p))+
    (1-r.y)*Math.log(Math.max(1e-8,1-r.p))),0)/rows.length;
const correct=(rows:Array<{p:number;y:0|1}>)=>
  rows.filter(r=>Number(r.p>=.5)===r.y).length/rows.length;
export function pairedImprovementLower95(model:Array<{p:number;y:0|1}>,
  baseline:Array<{p:number;y:0|1}>):number|null{
  if(model.length<2||baseline.length!==model.length)return null;
  const diff=model.map((row,i)=>
    (baseline[i]!.p-row.y)**2-(row.p-row.y)**2);
  const mean=diff.reduce((a,v)=>a+v,0)/diff.length;
  const variance=diff.reduce((a,v)=>a+(v-mean)**2,0)/(diff.length-1);
  return Number.isFinite(variance)?
    mean-1.96*Math.sqrt(variance/diff.length):null;
}
const fit=(items:Item[]):Feature=>{
  const w:Feature=[0,1,0,0,0,0];const rate=.15,regularization=.13;
  for(let round=0;round<240;round++){
    const grad:Feature=[0,0,0,0,0,0];
    for(const item of items){
      const delta=sigmoid(dot(w,item.features))-item.y;
      for(let j=0;j<6;j++)grad[j]=grad[j]!+delta*item.features[j]!;
    }
    for(let j=0;j<6;j++)
      w[j]=Math.max(-8,Math.min(8,
        w[j]!-rate*(grad[j]!/items.length+(j===0?0:regularization*w[j]!))));
  }
  return w;
};
const asOf=(date:string)=>Date.parse(date);
const valid=(v:number)=>Number.isFinite(v);
type Point={at:number;winRate?:number;matchesPlayed?:number;adr?:number;kast?:number|null};
const index=<T extends {teamId:string}>(data:T[],date:(v:T)=>number)=>{
  const result=new Map<string,T[]>();
  for(const v of data){
    const at=date(v);
    if(!valid(at))continue;
    const group=result.get(v.teamId)??[];
    group.push(v);result.set(v.teamId,group);
  }
  for(const values of result.values())values.sort((a,b)=>date(a)-date(b));
  return result;
};
function latest<T>(map:Map<string,T[]>,team:string,at:number,date:(v:T)=>number):T|null{
  const rows=map.get(team);
  if(!rows?.length)return null;
  let l=0,r=rows.length;
  while(l<r){const m=(l+r)>>>1;
    if(date(rows[m]!)<=at)l=m+1;else r=m;
  }
  return l?rows[l-1]!:null;
}
export type EnrichedTrainingReport={
  version:typeof ENRICHED_MODEL_VERSION;eligible:boolean;reason:string;
  trainCount:number;holdoutCount:number;faceitSamples:number;awpySamples:number;
  modelBrier:number|null;eloBrier:number|null;modelLogLoss:number|null;
  eloLogLoss:number|null;modelAccuracy:number|null;eloAccuracy:number|null;
  improvementLower95:number|null;formImprovementLower95:number|null;
  formBaselineBrier:number|null;formBaselineLogLoss:number|null;
  formBaselineAccuracy:number|null;diverseTeamCount:number;
  coefficients:Feature|null;
  trainedThrough:string|null;
  predict:(team1Id:string,team2Id:string,at:number)=>number|null;
};
export function trainEnrichedModel(args:{
  fixtures:EloFixture[];faceit:FaceitTeamEvidence[];awpy:AwpyTeamEvidence[];
  now?:number;
}):EnrichedTrainingReport{
  const now=args.now??Date.now();
  const faceit=index(args.faceit,v=>asOf(v.observedAt));
  const awpy=index(args.awpy,v=>asOf(v.observedAt));
  const ratings=new Map<string,{rating:number;games:number;recent:Array<0|1>}>();
  const get=(id:string)=>{let row=ratings.get(id);
    if(!row){row={rating:ELO_INITIAL,games:0,recent:[]};ratings.set(id,row);}return row;};
  const evidence=(team1:string,team2:string,cutoff:number):Feature|null=>{
    const fa=latest(faceit,team1,cutoff,v=>asOf(v.observedAt));
    const fb=latest(faceit,team2,cutoff,v=>asOf(v.observedAt));
    const a1=latest(awpy,team1,cutoff,v=>asOf(v.observedAt));
    const a2=latest(awpy,team2,cutoff,v=>asOf(v.observedAt));
    const freshFaceit=(v:FaceitTeamEvidence|null)=>Boolean(v&&
      asOf(v!.observedAt)>cutoff-90*86400_000&&v!.matchesPlayed>=20&&
      valid(v!.winRate)&&v!.winRate>=0&&v!.winRate<=1);
    const freshAwpy=(v:AwpyTeamEvidence|null)=>Boolean(v&&
      asOf(v!.observedAt)>cutoff-180*86400_000&&
      asOf(v!.sourceMatchAt)+ELO_RESULT_EMBARGO_MS<=cutoff&&
      valid(v!.adr)&&v!.adr>=0&&v!.adr<=1000);
    const f=freshFaceit(fa)&&freshFaceit(fb);
    const a=freshAwpy(a1)&&freshAwpy(a2);
    if(!f&&!a)return null;
    const elo=eloProbability(get(team1).rating,get(team2).rating);
    return [1,Math.log(elo/(1-elo)),f?fa!.winRate-fb!.winRate:0,
      a?(a1!.adr-a2!.adr)/100:0,f?1:0,a?1:0];
  };
  const games=args.fixtures.filter(isResolvedMatch)
    .filter(m=>asOf(m.scheduledAt!)+ELO_RESULT_EMBARGO_MS<=now)
    .sort((a,b)=>a.scheduledAt!.localeCompare(b.scheduledAt!)||a.id.localeCompare(b.id));
  const matured:EloFixture[]=[];
  const apply=(m:EloFixture)=>{const a=get(m.team1Id!),b=get(m.team2Id!);
    const p=eloProbability(a.rating,b.rating);
    const win=m.team1Score!>m.team2Score!?1:0;
    const delta=ELO_K*(win-p);
    a.rating+=delta;b.rating-=delta;a.games++;b.games++;
    a.recent.push(win as 0|1);b.recent.push((1-win) as 0|1);
    if(a.recent.length>10)a.recent.shift();
    if(b.recent.length>10)b.recent.shift();
  };
  const items:Item[]=[];
  for(const game of games){
    const kickoff=asOf(game.scheduledAt!);
    while(matured.length&&asOf(matured[0]!.scheduledAt!)+
      ELO_RESULT_EMBARGO_MS<=kickoff)apply(matured.shift()!);
    const team1=game.team1Id!,team2=game.team2Id!;
    const cutoff=kickoff-ELO_RESULT_EMBARGO_MS;
    const x=evidence(team1,team2,cutoff);
    if(x&&get(team1).games>=5&&get(team2).games>=5){
      const form=(id:string)=>{
        const recent=get(id).recent;
        return recent.length?recent.reduce<number>((sum,value)=>sum+value,0)/recent.length:.5;
      };
      items.push({at:kickoff,features:x,
        formFeatures:[1,x[1],form(team1)-form(team2),0,0,0],
        team1Id:team1,team2Id:team2,
        y:game.team1Score!>game.team2Score!?1:0,
        elo:sigmoid(x[1]),hasFaceit:Boolean(x[4]),hasAwpy:Boolean(x[5])});
    }
    matured.push(game);
  }
  while(matured.length&&asOf(matured[0]!.scheduledAt!)+
    ELO_RESULT_EMBARGO_MS<=now)apply(matured.shift()!);
  const count=items.length;
  const split=Math.floor(count*.7);
  const train=items.slice(0,split),test=items.slice(split);
  let w:Feature|null=null;
  let modelBrier:number|null=null,eloBrier:number|null=null;
  let modelLogLoss:number|null=null,eloLogLoss:number|null=null;
  let modelAccuracy:number|null=null,eloAccuracy:number|null=null;
  let improvementLower95:number|null=null;
  let formImprovementLower95:number|null=null;
  let formBaselineBrier:number|null=null;
  let formBaselineLogLoss:number|null=null;
  let formBaselineAccuracy:number|null=null;
  const diverseTeamCount=new Set(items.flatMap(i=>[i.team1Id,i.team2Id])).size;
  let eligible=false;
  let reason="FACEIT/Awpy: amostra pré-jogo insuficiente para validar um modelo novo.";
  if(train.length>=150&&test.length>=80){
    const fitted=fit(train);
    const formFitted=fit(train.map(i=>({...i,features:i.formFeatures})));
    const model=test.map(i=>({p:sigmoid(dot(fitted,i.features)),y:i.y}));
    const baseline=test.map(i=>({p:i.elo,y:i.y}));
    const formBaseline=test.map(i=>({p:sigmoid(dot(formFitted,i.formFeatures)),y:i.y}));
    modelBrier=brier(model);eloBrier=brier(baseline);
    modelLogLoss=loss(model);eloLogLoss=loss(baseline);
    modelAccuracy=correct(model);eloAccuracy=correct(baseline);
    formBaselineBrier=brier(formBaseline);
    formBaselineLogLoss=loss(formBaseline);
    formBaselineAccuracy=correct(formBaseline);
    improvementLower95=pairedImprovementLower95(model,baseline);
    formImprovementLower95=pairedImprovementLower95(model,formBaseline);
    const teamsTrain=new Set(train.flatMap(i=>[i.team1Id,i.team2Id])).size;
    const teamsTest=new Set(test.flatMap(i=>[i.team1Id,i.team2Id])).size;
    const diverse=teamsTrain>=12&&teamsTest>=8;
    // A hybrid FACEIT+Awpy label cannot be earned from only FACEIT player
    // matchmaking records or a handful of demos. Both sources must have
    // coverage in both the chronological training and future holdout periods.
    const completeSources=
      train.filter(x=>x.hasFaceit).length>=60&&
      train.filter(x=>x.hasAwpy).length>=30&&
      test.filter(x=>x.hasFaceit).length>=20&&
      test.filter(x=>x.hasAwpy).length>=15;
    const middle=Math.floor(test.length/2);
    const stable=[0,middle].every((start,j)=>{
      const end=j===0?middle:test.length;
      const cand=model.slice(start,end);
      return cand.length>=25&&brier(cand)<=Math.min(
        brier(baseline.slice(start,end)),
        brier(formBaseline.slice(start,end)))+.003;
    });
    eligible=diverse&&completeSources&&stable&&
      modelBrier<=Math.min(eloBrier,formBaselineBrier)-.002&&
      modelLogLoss<Math.min(eloLogLoss,formBaselineLogLoss)&&
      modelAccuracy>=Math.max(eloAccuracy,formBaselineAccuracy)&&
      improvementLower95!==null&&improvementLower95>0&&
      formImprovementLower95!==null&&formImprovementLower95>0;
    reason=!diverse?"Amostra concentrada em poucas equipes.":
      !completeSources?
        "FACEIT e Awpy precisam cobrir ambos os períodos de treino e teste.":
      !stable?"Desempenho instável entre períodos de teste.":
      eligible?"Melhora contra Elo e Elo + forma demonstrada no teste.":
      "Sem ganho confiável contra os modelos de referência.";
    if(eligible)w=fit(items);
  }
  return {
    version:ENRICHED_MODEL_VERSION,eligible,reason,
    trainCount:train.length,holdoutCount:test.length,
    faceitSamples:items.filter(i=>i.hasFaceit).length,
    awpySamples:items.filter(i=>i.hasAwpy).length,
    modelBrier,eloBrier,modelLogLoss,eloLogLoss,
    modelAccuracy,eloAccuracy,improvementLower95,
    formImprovementLower95,formBaselineBrier,formBaselineLogLoss,
    formBaselineAccuracy,diverseTeamCount,
    coefficients:w,trainedThrough:games.at(-1)?.scheduledAt??null,
    predict:(team1Id,team2Id,at)=>{
      if(!eligible||!w||!Number.isFinite(at)||at<=now||team1Id===team2Id)return null;
      const cutoff=Math.min(at,Date.now())-ELO_RESULT_EMBARGO_MS;
      const x=evidence(team1Id,team2Id,cutoff);
      return x?sigmoid(dot(w,x)):null;
    },
  };
}
