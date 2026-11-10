/** Reliability is an evidence-based state, not a decorative badge.
 * "High" is reserved for historical performance verified on immutable
 * PRE-game forecasts. It never implies guaranteed accuracy or profit.
 */
import {eloProbability} from "./elo";
import {snapshotTeam1Outcome,verifyForecastIntegrity} from "./forecast-integrity";
export type ReliabilityGrade="high"|"developing"|"blocked";
export type ScoredPrediction={probability:number;outcome:0|1;
  eloProbability:number;createdAt:string;scheduledAt:string};
/** One resolved pre-game forecast checked against its fixture: the row the
 * reliability audit scores, or `null` when it breaks an integrity rule (a
 * history violation). The outcome and the Elo baseline follow the SNAPSHOT's
 * team 1 (the side of the recorded probability): the provider may have moved
 * the same two teams to the other slots, and scoring by `matches.team1_id`
 * would then invert the result. */
export function auditResolvedForecast(
  p:{created_at:string;inputs_snapshot:unknown;team1_win_prob:unknown;actual_winner_team_id:unknown},
  match:{scheduled_at:string;status:string;team1_id:string|null;team2_id:string|null;
    team1_score:number|null;team2_score:number|null}|null|undefined,
):ScoredPrediction|null{
  if(!match)return null;
  const validity=verifyForecastIntegrity({
    createdAt:p.created_at,scheduledAt:match.scheduled_at,
    team1Id:match.team1_id,team2Id:match.team2_id,
    snapshot:p.inputs_snapshot,
  });
  if(!validity.ok)return null;
  if(match.status!=="finished"||!Number.isInteger(match.team1_score)||
    !Number.isInteger(match.team2_score)||match.team1_score===match.team2_score)return null;
  const winId=match.team1_score!>match.team2_score!?match.team1_id:match.team2_id;
  if(p.actual_winner_team_id!==winId)return null;
  const outcome=snapshotTeam1Outcome(p.inputs_snapshot,winId);
  if(outcome===null)return null;
  const snap=p.inputs_snapshot as Record<string,unknown>;
  const a=Number(snap["team1Rating"]),b=Number(snap["team2Rating"]);
  if(!Number.isFinite(a)||!Number.isFinite(b))return null;
  const prob=Number(p.team1_win_prob);
  if(!Number.isFinite(prob)||prob<=0||prob>=1)return null;
  return {probability:prob,eloProbability:eloProbability(a,b),outcome,
    createdAt:p.created_at,scheduledAt:match.scheduled_at};
}
export type ReliabilityInputs={
  now:number;
  lastSyncAt:string|null;lastSyncStatus:string|null;
  recentSyncSuccesses:number;
  lastAgentAt:string|null;lastAgentStatus:string|null;
  faceitLinked:number;faceitSnapshots:number;awpyAttested:number;
  faceitSamples:number;awpySamples:number;
  enrichedEligible:boolean;
  aiPicks:number;aiSettled:number;historyViolations:number;
  stalePending:number;scoredPredictions:ScoredPrediction[];
};
export type GradeDetail={grade:ReliabilityGrade;label:string;reason:string;
  count:number|null;};
export type ReliabilityOverview={
  software:GradeDetail;predictions:GradeDetail;
  sources:GradeDetail;history:GradeDetail;
  accuracy:number|null;brier:number|null;eloBrier:number|null;
  calibrationError:number|null;pairedLower95:number|null;scored:number;
};
const time=(s:string|null)=>s?Date.parse(s):NaN;
const recent=(date:string|null,now:number,maxAge:number)=>
  Number.isFinite(time(date))&&time(date)<=now&&now-time(date)<=maxAge;
const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/a.length;
export function scorePredictions(rows:ScoredPrediction[]){
  const valid=rows.filter(r=>
    Number.isFinite(r.probability)&&r.probability>0&&r.probability<1&&
    Number.isFinite(r.eloProbability)&&r.eloProbability>0&&r.eloProbability<1&&
    (r.outcome===0||r.outcome===1)&&
    Number.isFinite(Date.parse(r.createdAt))&&Number.isFinite(Date.parse(r.scheduledAt))&&
    Date.parse(r.createdAt)<Date.parse(r.scheduledAt));
  if(!valid.length)return {count:0,accuracy:null as number|null,
    brier:null as number|null,eloBrier:null as number|null,
    calibrationError:null as number|null,pairedLower95:null as number|null};
  const b=valid.map(r=>(r.probability-r.outcome)**2);
  const e=valid.map(r=>(r.eloProbability-r.outcome)**2);
  const diffs=b.map((v,i)=>e[i]!-v);
  const avg=mean(diffs);
  const variance=diffs.length>1?diffs.reduce((s,v)=>s+(v-avg)**2,0)/(diffs.length-1):null;
  const bins=Array.from({length:10},()=>[] as ScoredPrediction[]);
  for(const r of valid)bins[Math.min(9,Math.floor(r.probability*10))]!.push(r);
  const calibrationError=bins.reduce((sum,bin)=>
    sum+(bin.length/valid.length)*
      (bin.length?Math.abs(mean(bin.map(x=>x.probability))-mean(bin.map(x=>x.outcome))):0),0);
  return {
    count:valid.length,
    accuracy:mean(valid.map(r=>Number((r.probability>=.5)===Boolean(r.outcome)))),
    brier:mean(b),eloBrier:mean(e),calibrationError,
    pairedLower95:variance===null?null:avg-1.96*Math.sqrt(variance/diffs.length),
  };
}
export function gradeAiReliability(i:ReliabilityInputs):ReliabilityOverview{
  const sc=scorePredictions(i.scoredPredictions);
  const softwareReady=recent(i.lastSyncAt,i.now,45*60_000)&&
    i.lastSyncStatus==="success";
  const softwareHigh=softwareReady&&i.recentSyncSuccesses>=3&&
    recent(i.lastAgentAt,i.now,5*3600_000)&&
    i.lastAgentStatus==="success";
  const sourcesHigh=i.faceitLinked>=20&&i.faceitSnapshots>=200&&
    i.awpyAttested>=50&&i.faceitSamples>=150&&i.awpySamples>=80&&
    i.enrichedEligible&&recent(i.lastAgentAt,i.now,5*3600_000);
  const predictHigh=sc.count>=250&&sc.brier!==null&&sc.eloBrier!==null&&
    sc.brier<sc.eloBrier&&sc.calibrationError!==null&&
    sc.calibrationError<=.05&&sc.pairedLower95!==null&&sc.pairedLower95>0;
  const historyHigh=i.aiPicks>=150&&i.aiSettled>=100&&
    i.historyViolations===0&&i.stalePending===0;
  return {
    software:{
      grade:softwareHigh?"high":softwareReady?"developing":"blocked",
      label:softwareHigh?"Monitoramento consistente":"Acompanhamento necessário",
      reason:softwareReady?
        softwareHigh?"Agentes e sincronizações recentes confirmados.":
        "Sincronização recente existe, mas faltam execuções regulares comprovadas.":
        "Sincronização recente bem-sucedida não foi comprovada.",
      count:i.recentSyncSuccesses,
    },
    predictions:{
      grade:predictHigh?"high":sc.count?"developing":"blocked",
      label:predictHigh?"Precisão prospectiva validada":"Precisão ainda não comprovada",
      reason:predictHigh?
        "Amostra prospectiva com calibração e vantagem estatística sobre Elo.":
        "Exige no mínimo 250 previsões anteriores ao jogo, calibradas e superiores ao Elo.",
      count:sc.count,
    },
    sources:{
      grade:sourcesHigh?"high":
        (i.faceitSnapshots>0||i.awpyAttested>0)?"developing":"blocked",
      label:sourcesHigh?"Fontes verificadas":"Coleta FACEIT/Awpy incompleta",
      reason:sourcesHigh?
        "Duas fontes com identidades, amostras datadas e modelo aprovado.":
        "Precisamos de vínculos, snapshots, demos validadas e teste cronológico aprovado.",
      count:i.faceitSnapshots+i.awpyAttested,
    },
    history:{
      grade:i.historyViolations>0?"blocked":historyHigh?"high":
        i.aiPicks>0?"developing":"blocked",
      label:historyHigh?"Histórico auditável":"Histórico requer validação",
      reason:i.historyViolations>0?
        "Existem registros inconsistentes. Suspenda as métricas até investigar.":
        historyHigh?"Resultados reais e auditoria temporal sem inconsistências detectadas.":
        "É preciso acumular palpites e resultados prévios com integridade verificada.",
      count:i.aiSettled,
    },
    accuracy:sc.accuracy,brier:sc.brier,eloBrier:sc.eloBrier,
    calibrationError:sc.calibrationError,pairedLower95:sc.pairedLower95,
    scored:sc.count,
  };
}
