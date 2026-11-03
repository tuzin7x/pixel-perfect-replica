/**
 * Dedicated, idempotent reconciler for official results. Runs on every
 * automatic path (scheduled_full, scheduled_live, browser_live), independent
 * of FACEIT or model training. Writes only outcome columns allowed by the DB
 * triggers; probabilities, odds and stakes are never touched.
 */
import {brierScore,logLoss} from "./engine/metrics";
import {predictionResolution,staleJobIds,STALE_JOB_MESSAGE} from "./engine/settlement";
import {pendingLedgerPages} from "./pending-ledger-pages";

type Db=any;
export type SettlementRun={
  predictionsResolved:number;predictionsSkipped:Record<string,number>;
  botPicksSettled:number;catalogSettled:number;staleJobsClosed:number;
  opinionsRecorded:number;opinionsSettled:number;analysesSnapshotted:number;
  issues:string[];
};

/** Close sync logs whose worker died; the row is kept for the audit trail. */
export async function reapStaleSyncJobs(db:Db,now=Date.now()):Promise<number>{
  const {data,error}=await db.from("data_sync_logs")
    .select("id,status,started_at").eq("status","running")
    .order("started_at",{ascending:true}).limit(100);
  if(error)throw error;
  const ids=staleJobIds(data??[],now);
  if(!ids.length)return 0;
  const {error:updateError}=await db.from("data_sync_logs").update({
    status:"error",finished_at:new Date(now).toISOString(),error_message:STALE_JOB_MESSAGE,
  }).in("id",ids).eq("status","running");
  if(updateError)throw updateError;
  return ids.length;
}

export async function resolveFinishedPredictions(db:Db):Promise<{resolved:number;skipped:Record<string,number>}>{
  const skipped:Record<string,number>={};
  let resolved=0;
  for await(const open of pendingLedgerPages<any>(()=>db.from("predictions")
    .select("id,match_id,created_at,team1_win_prob,inputs_snapshot")
    .is("resolved_at",null),"created_at",new Date().toISOString(),300)){
    const ids=[...new Set(open.map((r:{match_id:string})=>r.match_id))];
    const {data:finished,error:finishError}=await db.from("matches")
      .select("id,status,format,team1_id,team2_id,team1_score,team2_score,scheduled_at")
      .in("id",ids).eq("status","finished");
    if(finishError)throw new Error("Falha ao conferir resultados oficiais das previsões.");
    const byId=new Map<string,any>((finished??[]).map((m:any)=>[m.id,m]));
    for(const row of open){
      const m=byId.get(row.match_id);
      if(!m)continue; // not finished yet: nothing to resolve
      const decision=predictionResolution(row,m);
      if(!decision.ok){skipped[decision.reason]=(skipped[decision.reason]??0)+1;continue;}
      const p=Number(row.team1_win_prob);
      const {error:updateError}=await db.from("predictions").update({
        actual_winner_team_id:decision.winnerTeamId,
        resolved_at:new Date().toISOString(),
        brier:brierScore([{p,outcome:decision.outcome}]),
        log_loss:logLoss([{p,outcome:decision.outcome}]),
      }).eq("id",row.id).is("resolved_at",null);
      if(updateError)throw new Error("Não foi possível avaliar uma previsão concluída.");
      resolved++;
    }
  }
  return {resolved,skipped};
}

/** Each step is isolated so one failure is logged without blocking others. */
export async function settleOfficialRecords(db:Db):Promise<SettlementRun>{
  const out:SettlementRun={predictionsResolved:0,predictionsSkipped:{},
    botPicksSettled:0,catalogSettled:0,staleJobsClosed:0,
    opinionsRecorded:0,opinionsSettled:0,analysesSnapshotted:0,issues:[]};
  const step=async(name:string,fn:()=>Promise<void>)=>{
    try{await fn();}catch(e){out.issues.push(name+": "+(e instanceof Error?e.message:"falha").slice(0,140));}
  };
  await step("jobs",async()=>{out.staleJobsClosed=await reapStaleSyncJobs(db);});
  await step("previsões",async()=>{
    const r=await resolveFinishedPredictions(db);
    out.predictionsResolved=r.resolved;out.predictionsSkipped=r.skipped;
  });
  await step("bot_picks",async()=>{
    const {findMaturedPicks}=await import("./bot-winrate.server");
    out.botPicksSettled=await findMaturedPicks(db);
  });
  await step("sinais",async()=>{
    const {settleCatalogSignals}=await import("./bot-catalog-ledger.server");
    out.catalogSettled=await settleCatalogSignals(db);
  });
  await step("palpites",async()=>{
    const {settlePregameOpinions,recordPregameOpinions}=await import("./pregame-opinions.server");
    out.opinionsSettled=await settlePregameOpinions(db);
    // Every sync path also records new pre-game picks (T-24h .. kickoff).
    out.opinionsRecorded=(await recordPregameOpinions(db)).recorded;
  });
  await step("analises",async()=>{
    const {snapshotPregameAnalyses}=await import("./pregame-opinions.server");
    out.analysesSnapshotted=await snapshotPregameAnalyses(db);
  });
  return out;
}
