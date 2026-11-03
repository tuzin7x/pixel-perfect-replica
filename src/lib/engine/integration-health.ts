/**
 * Pure integration-health rules (monitoring). Inputs are audit rows already
 * stored by the jobs; nothing here calls a provider or writes data.
 * States never claim a source is connected when it holds no data:
 *  - ok          completed recently, no open failures
 *  - degraded    partial run, a recent failure, a stuck run or mild staleness
 *  - down        repeated failures or clearly stale
 *  - no_data     reachable/configured but zero usable records
 *  - not_connected  no credential/integration
 *  - waiting     nothing has run yet
 */
export type HealthState="ok"|"degraded"|"down"|"no_data"|"not_connected"|"waiting";
export type RunRow={
  job_type:string;status:string;started_at:string;
  finished_at:string|null;error_message:string|null;
};
export type HealthCheck={
  id:string;label:string;state:HealthState;summary:string;
  lastSuccessAt:string|null;lastAttemptAt:string|null;
  attempts24h:number;failures24h:number;consecutiveFailures:number;
  nextCheckAt:string|null;issue:string|null;
};

const MIN=60_000,HOUR=60*MIN,DAY=24*HOUR;
const t=(s:string|null|undefined)=>{const v=s?Date.parse(s):NaN;return Number.isFinite(v)?v:NaN;};
const iso=(ms:number)=>new Date(ms).toISOString();

/** Strip anything that could carry a credential or private payload. */
export function sanitizeIssue(raw:string|null|undefined):string|null{
  if(!raw)return null;
  let s=String(raw)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi,"Bearer [oculto]")
    .replace(/https?:\/\/[^\s"']+/gi,u=>u.split("?")[0]!)
    .replace(/\b(sb_[a-z]+_[A-Za-z0-9_-]+)\b/g,"[oculto]")
    .replace(/\b(?:key|token|secret|password|apikey)\s*[=:]\s*\S+/gi,"[oculto]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g,"[oculto]")
    .replace(/\s+/g," ").trim();
  if(s.length>160)s=s.slice(0,157)+"...";
  return s||null;
}

const newestFirst=(rows:RunRow[])=>[...rows].sort((a,b)=>t(b.started_at)-t(a.started_at));

/** Consecutive `error` runs from the newest completed attempt backwards.
 * `running` and `skipped` (overlap guard, no work) rows are ignored;
 * `success`/`partial` end the streak. */
export function consecutiveFailures(rows:RunRow[]):number{
  let n=0;
  for(const r of newestFirst(rows)){
    if(r.status==="running"||r.status==="skipped")continue;
    if(r.status==="error"){n++;continue;}
    break;
  }
  return n;
}

export type BackoffPolicy={threshold:number;baseMs:number;capMs:number};
export const DEFAULT_BACKOFF:BackoffPolicy={threshold:3,baseMs:10*MIN,capMs:30*MIN};

/** Exponential backoff after repeated failures. Bounded (cap) so a fixed
 * deployment recovers by itself; never retries in a tight loop. */
export function cronBackoff(rows:RunRow[],now:number,policy:BackoffPolicy=DEFAULT_BACKOFF):
  {allowed:boolean;consecutiveFailures:number;nextAttemptAt:string|null}{
  const n=consecutiveFailures(rows);
  if(n<policy.threshold)return {allowed:true,consecutiveFailures:n,nextAttemptAt:null};
  const lastFailure=newestFirst(rows).find(r=>r.status==="error");
  const at=t(lastFailure?.finished_at)||t(lastFailure?.started_at);
  if(!Number.isFinite(at))return {allowed:true,consecutiveFailures:n,nextAttemptAt:null};
  const delay=Math.min(policy.capMs,policy.baseMs*2**(n-policy.threshold));
  const next=at+delay;
  return {allowed:now>=next,consecutiveFailures:n,nextAttemptAt:iso(next)};
}

/** Health of one scheduled/background job type from its audit rows. */
export function assessJob(x:{
  id:string;label:string;rows:RunRow[];expectedEveryMs:number;now:number;
  backoff?:BackoffPolicy|null;
}):HealthCheck{
  const rows=newestFirst(x.rows);
  const recent=rows.filter(r=>x.now-t(r.started_at)<=DAY);
  const completed=rows.find(r=>r.status==="success"||r.status==="partial");
  const lastSuccess=rows.find(r=>r.status==="success")??null;
  const latest=rows.find(r=>r.status!=="running"&&r.status!=="skipped")??null;
  const fails=consecutiveFailures(rows);
  const stuck=rows.find(r=>r.status==="running"&&x.now-t(r.started_at)>10*MIN);
  const base:HealthCheck={
    id:x.id,label:x.label,state:"ok",summary:"",
    // A partial execution is not a success, even when it made progress.
    lastSuccessAt:(lastSuccess?.finished_at??lastSuccess?.started_at)??null,
    lastAttemptAt:rows[0]?.started_at??null,
    attempts24h:recent.length,
    failures24h:recent.filter(r=>r.status==="error").length,
    consecutiveFailures:fails,nextCheckAt:null,
    issue:sanitizeIssue(latest?.status==="success"?null:latest?.error_message),
  };
  if(!rows.length)return {...base,state:"waiting",summary:"Nenhuma execução registrada."};
  const back=x.backoff===null?null:cronBackoff(rows,x.now,x.backoff??DEFAULT_BACKOFF);
  const lastAttempt=t(rows[0]!.started_at);
  const planned=back&&!back.allowed?t(back.nextAttemptAt):lastAttempt+x.expectedEveryMs;
  // A planned time already in the past is not a real next check: omit it.
  base.nextCheckAt=Number.isFinite(planned)&&planned>=x.now-MIN?iso(planned):null;
  const age=completed?x.now-(t(completed.finished_at)||t(completed.started_at)):Infinity;
  if(fails>=3||age>3*x.expectedEveryMs+10*MIN){
    const since=base.lastSuccessAt?"sem sucesso há "+Math.round((x.now-t(base.lastSuccessAt))/MIN)+" min":"nenhum sucesso registrado";
    return {...base,state:"down",
      summary:(fails?fails+" falhas seguidas; ":"Sem conclusão recente; ")+since+
        (back&&!back.allowed?"; novas tentativas espaçadas":"")+(base.nextCheckAt?"":"; sem nova tentativa registrada")+"."};
  }
  if(stuck)return {...base,state:"degraded",summary:"Execução iniciada há mais de 10 min sem conclusão."};
  if(fails>0)return {...base,state:"degraded",summary:"Última execução falhou; a anterior concluiu."};
  if(latest?.status==="partial")return {...base,state:"degraded",summary:"Última execução concluiu com pendências."};
  if(lastSuccess===null)return {...base,state:"degraded",summary:"Execuções concluíram só parcialmente."};
  if(age>1.5*x.expectedEveryMs+5*MIN)return {...base,state:"degraded",summary:"Atualização mais lenta que o previsto."};
  return {...base,state:"ok",summary:"Concluída no intervalo previsto.",issue:null};
}

export type FixtureFreshnessRow={
  status:string;scheduled_at:string|null;fetched_at:string|null;live_updated_at:string|null;
};
/** Fixtures the provider should already have moved on. Never infers that a
 * game is live from the clock; only flags that our copy is not refreshed. */
export function assessFixtureFreshness(rows:FixtureFreshnessRow[],now:number):HealthCheck{
  const overdue=rows.filter(r=>r.status==="upcoming"&&t(r.scheduled_at)<now-30*MIN&&
    !(t(r.fetched_at)>now-30*MIN)).length;
  const staleLive=rows.filter(r=>r.status==="live"&&
    !(Math.max(t(r.live_updated_at)||0,t(r.fetched_at)||0)>now-15*MIN)).length;
  const newest=rows.reduce((m,r)=>Math.max(m,t(r.fetched_at)||0,t(r.live_updated_at)||0),0);
  const total=overdue+staleLive;
  const state:HealthState=!rows.length?"waiting":total===0?"ok":total>=5?"down":"degraded";
  return {id:"fixtures",label:"Partidas (agenda e ao vivo)",state,
    summary:!rows.length?"Nenhuma partida próxima na base.":total===0?
      "Partidas próximas e ao vivo atualizadas.":
      [overdue?overdue+" já deveriam ter começado e não foram reconferidas há 30 min":"",
        staleLive?staleLive+" ao vivo sem atualização há 15 min":""].filter(Boolean).join("; ")+".",
    lastSuccessAt:newest?iso(newest):null,lastAttemptAt:null,attempts24h:0,failures24h:0,
    consecutiveFailures:0,nextCheckAt:null,issue:null};
}

/** Pending ledger rows whose fixture already has an official final result. */
export function assessSettlementBacklog(resultSavedAt:Array<string|null>,now:number):HealthCheck{
  const ages=resultSavedAt.map(s=>now-t(s)).filter(Number.isFinite);
  const oldest=ages.length?Math.max(...ages):0;
  const n=resultSavedAt.length;
  const state:HealthState=n===0?"ok":oldest>2*HOUR?"down":oldest>30*MIN?"degraded":"ok";
  return {id:"settlement",label:"Liquidação dos palpites",state,
    summary:n===0?"Nenhum palpite aguardando com resultado oficial já salvo.":
      n+" palpite(s) com resultado oficial salvo ainda pendente(s); o mais antigo há "+
      Math.round(oldest/MIN)+" min.",
    lastSuccessAt:null,lastAttemptAt:null,attempts24h:0,failures24h:0,
    consecutiveFailures:0,nextCheckAt:null,issue:null};
}

export function assessFaceit(x:{
  configured:boolean;authenticated:boolean|null;probeAt:string|null;
  verifiedLinks:number;pendingCandidates:number;snapshots:number;
  webhookEvents:number;lastWebhookAt:string|null;
}):HealthCheck{
  const base:HealthCheck={id:"faceit",label:"FACEIT",state:"no_data",summary:"",
    lastSuccessAt:x.probeAt,lastAttemptAt:x.probeAt,attempts24h:0,failures24h:0,
    consecutiveFailures:0,nextCheckAt:null,issue:null};
  if(!x.configured)return {...base,state:"not_connected",summary:"Chave FACEIT não configurada."};
  if(x.authenticated===false)return {...base,state:"down",summary:"A FACEIT recusou a última verificação de acesso."};
  const parts=[
    x.authenticated?"acesso autenticado":"acesso ainda não verificado",
    x.verifiedLinks+" identidades verificadas",
    x.pendingCandidates+" candidatos aguardando revisão",
    x.snapshots+" snapshots",
    x.webhookEvents?x.webhookEvents+" eventos de webhook":"nenhum evento de webhook recebido",
  ];
  if(x.verifiedLinks===0||x.snapshots===0)
    return {...base,state:"no_data",summary:"Sem cobertura: "+parts.join(", ")+"."};
  return {...base,state:"ok",summary:parts.join(", ")+".",lastSuccessAt:x.lastWebhookAt??x.probeAt};
}

export function assessOddsFeed(x:{ok:boolean|null;checkedAt:string|null;markets:number;issue:string|null}):HealthCheck{
  const base:HealthCheck={id:"odds",label:"Odds Polymarket (Gamma)",state:"waiting",summary:"",
    lastSuccessAt:x.ok?x.checkedAt:null,lastAttemptAt:x.checkedAt,attempts24h:0,failures24h:0,
    consecutiveFailures:x.ok===false?1:0,nextCheckAt:null,issue:sanitizeIssue(x.issue)};
  if(x.ok===null)return {...base,summary:"Ainda não verificado."};
  if(!x.ok)return {...base,state:"down",summary:"Catálogo de mercados não respondeu."};
  return {...base,state:x.markets>0?"ok":"no_data",
    summary:x.markets>0?x.markets+" eventos CS2 no catálogo.":"Catálogo respondeu sem eventos CS2."};
}

const RANK:Record<HealthState,number>={ok:0,waiting:1,no_data:1,not_connected:1,degraded:2,down:3};
export function worstState(checks:HealthCheck[]):HealthState{
  return checks.reduce<HealthState>((w,c)=>RANK[c.state]>RANK[w]?c.state:w,"ok");
}
