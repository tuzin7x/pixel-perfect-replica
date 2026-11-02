import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {eloProbability} from "@/lib/engine/elo";
import {verifyForecastIntegrity} from "@/lib/engine/forecast-integrity";
import {gradeAiReliability,type ReliabilityOverview,type ScoredPrediction} from "@/lib/engine/reliability-grade";
const int=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:0;
export type AiReliabilityDiagnostics=ReliabilityOverview&{
  checkedAt:string;totalPredictions:number;settledPicks:number;
  sourceNote:string;sampleLimited:boolean;
};
/** Admin-only, read-only probe. No API tokens, user IDs or raw player stats
 * leave the server. Missing source queries FAIL CLOSED instead of showing 0.
 */
export const getAiReliabilityDiagnostics=createServerFn({method:"GET"})
.middleware([requireSupabaseAuth]).handler(async({context}):Promise<AiReliabilityDiagnostics>=>{
  const {data:admin,error:roleError}=await context.supabase.rpc("has_role",{
    _user_id:context.userId,_role:"admin",
  });
  if(roleError||!admin)throw new Error("Diagnóstico reservado à Administração.");
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const db=supabaseAdmin as any;
  const [
    syncs,agents,links,teamSnapshots,attested,audits,pickCount,picks,
    forecastCount,forecasts,
  ]=await Promise.all([
    db.from("data_sync_logs").select("status,started_at")
      .eq("source_id","pandascore").order("started_at",{ascending:false}).limit(12),
    db.from("data_sync_logs").select("status,started_at")
      .eq("job_type","model_agents").order("started_at",{ascending:false}).limit(1),
    db.from("external_ids").select("id",{count:"exact",head:true})
      .eq("source_id","faceit"),
    db.from("faceit_team_snapshots").select("id",{count:"exact",head:true}),
    db.from("awpy_team_attestations").select("id",{count:"exact",head:true}),
    db.from("enriched_model_audits")
      .select("eligible,faceit_samples,awpy_samples")
      .order("evaluated_at",{ascending:false}).limit(1),
    db.from("bot_picks").select("id",{count:"exact",head:true}).eq("mode","ai"),
    db.from("bot_picks").select(
      "id,match_id,created_at,scheduled_at,mode,outcome,predicted_team_id,actual_winner_team_id,settled_at,profit_units"
    ).eq("mode","ai").order("created_at",{ascending:false}).limit(1200),
    db.from("predictions").select("id",{count:"exact",head:true})
      .eq("is_pre_match",true),
    db.from("predictions").select(
      "id,match_id,created_at,inputs_snapshot,team1_win_prob,actual_winner_team_id,resolved_at"
    ).eq("is_pre_match",true).not("resolved_at","is",null)
      .order("created_at",{ascending:false}).limit(1200),
  ]);
  const queries=[syncs,agents,links,teamSnapshots,attested,audits,
    pickCount,picks,forecastCount,forecasts];
  if(queries.some(x=>x.error))
    throw new Error("Uma ou mais fontes de auditoria estão indisponíveis. Não é possível certificar a IA.");
  const sourceIds=new Set<string>([
    ...(forecasts.data??[]).map((x:any)=>x.match_id),
    ...(picks.data??[]).map((x:any)=>x.match_id),
  ].filter((s:unknown):s is string=>typeof s==="string"));
  const byMatch=new Map<string,any>();
  const ids=[...sourceIds];
  for(let j=0;j<ids.length;j+=75){
    const {data,error}=await db.from("matches")
      .select("id,scheduled_at,team1_id,team2_id,team1_score,team2_score,status")
      .in("id",ids.slice(j,j+75));
    if(error)throw new Error("Não é possível verificar partidas usadas na auditoria.");
    for(const m of data??[])byMatch.set(m.id,m);
  }
  let violations=0,stalePending=0;
  const scored:ScoredPrediction[]=[];
  for(const p of forecasts.data??[]){
    const match=byMatch.get(p.match_id);
    if(!match){violations++;continue;}
    const validity=verifyForecastIntegrity({
      createdAt:p.created_at,scheduledAt:match.scheduled_at,
      team1Id:match.team1_id,team2Id:match.team2_id,
      snapshot:p.inputs_snapshot,
    });
    if(!validity.ok){violations++;continue;}
    if(match.status!=="finished"||!Number.isInteger(match.team1_score)||
      !Number.isInteger(match.team2_score)||match.team1_score===match.team2_score){
      violations++;continue;
    }
    const winId=match.team1_score>match.team2_score?match.team1_id:match.team2_id;
    if(p.actual_winner_team_id!==winId){violations++;continue;}
    const snap=p.inputs_snapshot as any;
    const a=Number(snap.team1Rating),b=Number(snap.team2Rating);
    if(!Number.isFinite(a)||!Number.isFinite(b)){violations++;continue;}
    const prob=Number(p.team1_win_prob);
    if(!Number.isFinite(prob)||prob<=0||prob>=1){violations++;continue;}
    scored.push({
      probability:prob,eloProbability:eloProbability(a,b),
      outcome:winId===match.team1_id?1:0,
      createdAt:p.created_at,scheduledAt:match.scheduled_at,
    });
  }
  for(const p of picks.data??[]){
    const match=byMatch.get(p.match_id);
    const created=Date.parse(p.created_at),scheduled=Date.parse(p.scheduled_at);
    if(!Number.isFinite(created)||!Number.isFinite(scheduled)||created>=scheduled||
      !match||![match.team1_id,match.team2_id].includes(p.predicted_team_id)){
      violations++;continue;
    }
    if(p.outcome==="pending"&&scheduled<Date.now()-48*3600_000&&
      match.status==="finished")stalePending++;
    if(p.outcome!=="pending"&&(!p.settled_at||!Number.isFinite(Number(p.profit_units))||
      (p.outcome!=="void"&&!p.actual_winner_team_id)))violations++;
  }
  const newest=(syncs.data??[])[0];
  const agent=(agents.data??[])[0];
  const audit=(audits.data??[])[0];
  const graded=gradeAiReliability({
    now:Date.now(),lastSyncAt:newest?.started_at??null,
    lastSyncStatus:newest?.status??null,
    recentSyncSuccesses:(syncs.data??[]).filter((x:any)=>x.status==="success").length,
    lastAgentAt:agent?.started_at??null,lastAgentStatus:agent?.status??null,
    faceitLinked:int(links.count),faceitSnapshots:int(teamSnapshots.count),
    awpyAttested:int(attested.count),
    faceitSamples:int(audit?.faceit_samples),awpySamples:int(audit?.awpy_samples),
    enrichedEligible:Boolean(audit?.eligible),
    aiPicks:int(pickCount.count),
    aiSettled:(picks.data??[]).filter((x:any)=>x.outcome==="won"||x.outcome==="lost").length,
    historyViolations:violations,stalePending,scoredPredictions:scored,
  });
  const sampleLimited=(picks.data??[]).length>=1200||(forecasts.data??[]).length>=1200;
  if(sampleLimited){
    // Not enough evidence to assert that ALL historical rows are clean.
    graded.history.grade="developing";
    graded.history.label="Auditoria parcial";
    graded.history.reason="Limite de amostra atingido; paginação de auditoria necessária.";
  }
  return {...graded,checkedAt:new Date().toISOString(),
    totalPredictions:int(forecastCount.count),
    settledPicks:(picks.data??[]).filter((x:any)=>["won","lost"].includes(x.outcome)).length,
    sourceNote:"FACEIT e Awpy só são confirmados após coleta e identificação verificadas.",
    sampleLimited};
});
