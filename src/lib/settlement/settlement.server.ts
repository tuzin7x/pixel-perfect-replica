/**
 * Dedicated, idempotent reconciler for official results. Runs on every
 * automatic path (scheduled_full, scheduled_live, browser_live), independent
 * of FACEIT or model training. Writes only outcome columns allowed by the DB
 * triggers; probabilities, odds and stakes are never touched.
 */
import {brierScore,logLoss} from "@/lib/engine/metrics";
import {predictionResolution,staleJobsByType} from "@/lib/engine/settlement";
import {pendingLedgerPages} from "@/lib/settlement/pending-ledger-pages";
import {errorText} from "@/lib/error-text";
import {shadowStepOutput} from "@/lib/shadow-step-output";

type Db=any;
export type SettlementRun={
  predictionsResolved:number;predictionsSkipped:Record<string,number>;
  botPicksSettled:number;catalogSettled:number;staleJobsClosed:number;
  opinionsRecorded:number;opinionsSettled:number;analysesSnapshotted:number;
  /** Audit Z1: fixtures that waited because their price read failed (retried next run, never abstained). */
  opinionsWaitedPriceRead?:number;
  /** Prediction Arena picks settled or voided (virtual units only). */
  arenaPicksSettled?:number;
  /** Prospective shadow forecasts (Elo champion vs V5) recorded / settled+voided. */
  shadowRecorded?:number;shadowSettled?:number;
  /** Polymarket quotes captured just before kickoff (evaluation only, never a model input). */
  marketSnapshots?:number;
  issues:string[];
};

/** Close sync logs whose worker died; the row is kept for the audit trail. */
export async function reapStaleSyncJobs(db:Db,now=Date.now()):Promise<number>{
  const {data,error}=await db.from("data_sync_logs")
    .select("id,status,started_at,job_type").eq("status","running")
    .order("started_at",{ascending:true}).limit(100);
  if(error)throw error;
  const stale=staleJobsByType(data??[],now);
  if(!stale.length)return 0;
  const byMessage=new Map<string,string[]>();
  for(const s of stale)byMessage.set(s.message,[...(byMessage.get(s.message)??[]),s.id]);
  for(const [message,ids] of byMessage){
    const {error:updateError}=await db.from("data_sync_logs").update({
      status:"error",finished_at:new Date(now).toISOString(),error_message:message,
    }).in("id",ids).eq("status","running");
    if(updateError)throw updateError;
  }
  return stale.length;
}

/** `predictionsSkipped` key of a resolution the TS rule accepted and the DB guard refused. */
export const GUARD_REFUSED="guard_refused";
export async function resolveFinishedPredictions(db:Db):Promise<{resolved:number;skipped:Record<string,number>}>{
  const skipped:Record<string,number>={};
  let resolved=0;
  for await(const open of pendingLedgerPages<any>(()=>db.from("predictions")
    .select("id,match_id,created_at,team1_win_prob,inputs_snapshot")
    .is("resolved_at",null),"created_at",new Date().toISOString(),300)){
    const ids=[...new Set(open.map((r:{match_id:string})=>r.match_id))];
    // Bound UUID filters independently of the 300-row ledger page. Complete
    // every lookup before writing outcomes, so a failed batch cannot score a
    // partial page. The pure result/identity rules below remain authoritative.
    const byId=new Map<string,any>();
    for(let start=0;start<ids.length;start+=80){
      const {data:finished,error:finishError}=await db.from("matches")
        .select("id,status,format,team1_id,team2_id,team1_score,team2_score,scheduled_at")
        .in("id",ids.slice(start,start+80)).eq("status","finished");
      if(finishError)throw new Error("Falha ao conferir resultados oficiais das previsões.");
      for(const match of finished??[])byId.set(match.id,match);
    }
    for(const row of open){
      const m=byId.get(row.match_id);
      if(!m)continue; // not finished yet: nothing to resolve
      const decision=predictionResolution(row,m);
      if(!decision.ok){skipped[decision.reason]=(skipped[decision.reason]??0)+1;continue;}
      const p=Number(row.team1_win_prob);
      // Another settlement worker can resolve the same forecast between
      // the pending read and this conditional write. Count only the winner.
      const {data:updated,error:updateError}=await db.from("predictions").update({
        actual_winner_team_id:decision.winnerTeamId,
        resolved_at:new Date().toISOString(),
        brier:brierScore([{p,outcome:decision.outcome}]),
        log_loss:logLoss([{p,outcome:decision.outcome}]),
      }).eq("id",row.id).is("resolved_at",null).select("id");
      // The DB guard (`protect_prediction`) re-checks the fixture. A refusal
      // (SQLSTATE 23514: the fixture changed since it was read, or TS and SQL
      // diverge, e.g. this code live before migration 0162) keeps the forecast
      // open and is counted, instead of aborting every newer resolution (the
      // page is read oldest first). Never silent: the caller reports it.
      if(updateError&&(updateError as {code?:unknown}).code==="23514"){
        skipped[GUARD_REFUSED]=(skipped[GUARD_REFUSED]??0)+1;continue;
      }
      if(updateError)throw new Error("Não foi possível avaliar uma previsão concluída.");
      resolved+=(updated??[]).length;
    }
  }
  return {resolved,skipped};
}

const emptyRun=():SettlementRun=>({predictionsResolved:0,predictionsSkipped:{},
  botPicksSettled:0,catalogSettled:0,staleJobsClosed:0,
  opinionsRecorded:0,opinionsSettled:0,analysesSnapshotted:0,arenaPicksSettled:0,issues:[]});

/** Settlement only (no new records, no analysis): cheap and idempotent. Runs
 * at the START of every scheduled sync too, so a run cancelled later by the
 * worker still settles results saved by earlier runs. Each step is isolated:
 * a failure is reported in `issues` (job becomes "partial"), never hidden. */
export async function settlePendingLedgers(db:Db,opts:{deadline?:number;onStep?:(name:string)=>void}={}):Promise<SettlementRun>{
  const out=emptyRun();
  const step=async(name:string,fn:()=>Promise<void>,critical=false)=>{
    opts.onStep?.(name);
    // Time budget: a step that would start after the deadline is deferred
    // (reported, so the run is "partial") instead of being cut mid-write.
    // Critical steps (stale-job reaper, visible picks) always run: a slow cold
    // start once spent the whole budget before the first step (2026-11-09);
    // the caller's watchdog still bounds the run.
    if(!critical&&opts.deadline!==undefined&&Date.now()>opts.deadline){
      out.issues.push(name+": adiado por limite de tempo; continua na próxima execução");return;
    }
    try{await fn();}catch(e){out.issues.push(name+": "+errorText(e,140));}
  };
  await step("jobs",async()=>{out.staleJobsClosed=await reapStaleSyncJobs(db);},true);
  // Visible picks first: they are what the Bot WinRate counts.
  await step("palpites",async()=>{
    const {settlePregameOpinions}=await import("@/lib/pregame-opinions.server");
    const stats={guardRefused:0};
    out.opinionsSettled=await settlePregameOpinions(db,stats);
    // A guard refusal is a TS/SQL divergence (or a fixture changed mid-run): never silent, job "partial".
    if(stats.guardRefused)out.issues.push("palpites: "+stats.guardRefused+" recusado(s) pelo gatilho guard_pregame_opinion; seguem pendentes (os demais foram liquidados)");
  },true);
  await step("bot_picks",async()=>{
    const {findMaturedPicks}=await import("@/lib/bot-winrate.server");
    out.botPicksSettled=await findMaturedPicks(db);
  });
  await step("sinais",async()=>{
    const {settleCatalogSignals}=await import("@/lib/bot-catalog-ledger.server");
    out.catalogSettled=await settleCatalogSignals(db);
  });
  await step("previsões",async()=>{
    const r=await resolveFinishedPredictions(db);
    out.predictionsResolved=r.resolved;out.predictionsSkipped=r.skipped;
    // A guard refusal is a TS/SQL divergence (or a fixture changed mid-run): job "partial".
    const refused=r.skipped[GUARD_REFUSED]??0;
    if(refused)out.issues.push("previsões: "+refused+" recusada(s) pelo gatilho protect_prediction; seguem abertas (as demais foram avaliadas)");
  });
  // Prediction Arena (users' virtual picks): last, cheapest when empty.
  await step("arena",async()=>{
    const {settleArenaPicks}=await import("@/lib/arena-picks.server");
    const r=await settleArenaPicks(db);
    out.arenaPicksSettled=r.settled+r.voided;
  });
  // Research-only shadow ledger: last, never blocks the visible ledgers.
  await step("shadow",async()=>{
    const {settleShadowForecasts}=await import("@/lib/shadow-forecasts.server");
    const r=await settleShadowForecasts(db);
    out.shadowSettled=r.settled+r.voided;
  });
  return out;
}

/** Full reconciler: settlement plus recording of new pre-game picks
 * (T-24h .. kickoff) and versioned analysis snapshots. */
export async function settleOfficialRecords(db:Db,opts:{skipSettle?:boolean}={}):Promise<SettlementRun>{
  // A caller that already settled in this run (sync's early settlement) skips the repeat:
  // the second pass made live runs hit the worker limit (~1%, bug hunter review 2026-11-09).
  const out=opts.skipSettle?emptyRun():await settlePendingLedgers(db);
  const step=async(name:string,fn:()=>Promise<void>)=>{
    try{await fn();}catch(e){out.issues.push(name+": "+errorText(e,140));}
  };
  // Champion shadow BEFORE the pick (policy p6): the Elo pick freezes the
  // champion's own T-24h number, so the row must exist when the pick is recorded.
  await step("shadow_registro",async()=>{
    const {recordShadowForecasts}=await import("@/lib/shadow-forecasts.server");
    const r=await recordShadowForecasts(db);
    out.shadowRecorded=r.recorded;
    // A guard refusal (e.g. a TS/SQL divergence on confirmed reschedules) is never silent (R22).
    for(const i of shadowStepOutput(r).issues)out.issues.push("shadow_registro: "+i);
  });
  await step("registro",async()=>{
    const {recordPregameOpinions}=await import("@/lib/pregame-opinions.server");
    const rec=await recordPregameOpinions(db);
    out.opinionsRecorded=rec.recorded;out.opinionsWaitedPriceRead=rec.waitedForPriceRead??0;
  });
  await step("analises",async()=>{
    const {snapshotPregameAnalyses}=await import("@/lib/pregame-opinions.server");
    out.analysesSnapshotted=await snapshotPregameAnalyses(db);
  });
  // V6/V7/map challengers, market snapshot and the odds series run in the
  // separate research job (scheduled-research.server.ts), so they can never
  // delay recording or settling picks.
  return out;
}

/** Sum two runs (early settle + end-of-run reconciler) for the job log. */
export function mergeSettlementRuns(a:SettlementRun,b:SettlementRun|null):SettlementRun{
  if(!b)return a;
  const skipped={...a.predictionsSkipped};
  for(const [k,v] of Object.entries(b.predictionsSkipped))skipped[k]=(skipped[k]??0)+v;
  return {
    predictionsResolved:a.predictionsResolved+b.predictionsResolved,predictionsSkipped:skipped,
    botPicksSettled:a.botPicksSettled+b.botPicksSettled,catalogSettled:a.catalogSettled+b.catalogSettled,
    staleJobsClosed:a.staleJobsClosed+b.staleJobsClosed,opinionsRecorded:a.opinionsRecorded+b.opinionsRecorded,opinionsWaitedPriceRead:(a.opinionsWaitedPriceRead??0)+(b.opinionsWaitedPriceRead??0),
    opinionsSettled:a.opinionsSettled+b.opinionsSettled,arenaPicksSettled:(a.arenaPicksSettled??0)+(b.arenaPicksSettled??0),
    shadowRecorded:(a.shadowRecorded??0)+(b.shadowRecorded??0),shadowSettled:(a.shadowSettled??0)+(b.shadowSettled??0),marketSnapshots:(a.marketSnapshots??0)+(b.marketSnapshots??0),analysesSnapshotted:a.analysesSnapshotted+b.analysesSnapshotted,
    issues:[...new Set([...a.issues,...b.issues])],
  };
}
