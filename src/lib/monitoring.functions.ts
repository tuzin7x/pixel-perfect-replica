import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {assessFaceit,assessFixtureFreshness,assessJob,assessOddsFeed,assessSettlementBacklog,
  worstState,type HealthCheck,type HealthState,type RunRow} from "@/lib/engine/integration-health";
import {lineupCoverage,type RosterObservation} from "@/lib/engine/lineup-asof";
import {postgameReport,reviewOpinion,type FormatReport,type OpinionReview} from "@/lib/engine/postgame-report";

export type EvidenceCoverage={
  window:string;fixtures:number;lineupBoth:number;lineupOne:number;lineupNone:number;
  lineupConflicts:number;lineupFutureOnly:number;faceitBoth:number;mapRows:number;
  rosterObservations:number;teamsWithRoster:number;verifiedFaceitIds:number;
};
export type IntegrationHealth={
  checkedAt:string;overall:HealthState;checks:HealthCheck[];evidence:EvidenceCoverage;isAdmin:boolean;
};

const MIN=60_000;
let oddsProbe:{at:number;ok:boolean;markets:number;issue:string|null}|null=null;

/** Read-only health snapshot. Reads audit tables with service access only
 * after authenticating the caller; members get states, admins also get the
 * sanitized last issue. No job is triggered from here. */
export const getIntegrationHealth=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<IntegrationHealth>=>{
    const {data:isAdmin}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as any;
    const now=Date.now();
    const since48=new Date(now-48*60*MIN).toISOString();
    const in48=new Date(now+48*60*MIN).toISOString();
    const [logs,fixtures,pendingOpinions,pendingPicks,faceitLinks,candidates,pSnaps,tSnaps,
      webhooks,lastWebhook,mapRows,agentRun]=await Promise.all([
      db.from("data_sync_logs").select("job_type,status,started_at,finished_at,error_message")
        .gte("started_at",since48).order("started_at",{ascending:false}).limit(1000),
      db.from("matches").select("id,status,scheduled_at,fetched_at,live_updated_at,team1_id,team2_id")
        .in("status",["upcoming","live"]).gte("scheduled_at",since48).lte("scheduled_at",in48).limit(1000),
      db.from("pregame_opinions").select("id,match:matches!inner(status,updated_at,winner_team_id)")
        .eq("outcome","pending").eq("match.status","finished").limit(500),
      db.from("bot_picks").select("id,match:matches!inner(status,updated_at,winner_team_id)")
        .eq("outcome","pending").eq("match.status","finished").limit(500),
      db.from("external_ids").select("entity_id,entity_type").eq("source_id","faceit").limit(5000),
      db.from("faceit_player_candidates").select("id",{count:"exact",head:true}).eq("status","pending"),
      db.from("faceit_player_snapshots").select("id",{count:"exact",head:true}),
      db.from("faceit_team_snapshots").select("id",{count:"exact",head:true}),
      db.from("faceit_webhook_events").select("id",{count:"exact",head:true}),
      db.from("faceit_webhook_events").select("received_at").order("received_at",{ascending:false}).limit(1),
      db.from("match_maps").select("id",{count:"exact",head:true}),
      db.from("data_sync_logs").select("details,started_at").eq("source_id","faceit")
        .eq("job_type","model_agents").order("started_at",{ascending:false}).limit(1),
    ]);
    if(logs.error||fixtures.error)throw new Error("Monitoramento indisponível: falha ao ler registros.");
    const rows=(logs.data??[]) as RunRow[];
    const by=(...types:string[])=>rows.filter(r=>types.includes(r.job_type));
    const checks:HealthCheck[]=[
      assessJob({id:"scheduled_live",label:"Atualização ao vivo agendada (3 min)",rows:by("scheduled_live"),expectedEveryMs:3*MIN,now}),
      assessJob({id:"scheduled_full",label:"Agenda completa agendada (15 min)",rows:by("scheduled_full"),expectedEveryMs:15*MIN,now}),
      // Dedicated ledger reconciler is independent from the match sync. Without
      // this check, pending Elo/V5 and Arena outcomes may silently stop updating.
      assessJob({id:"scheduled_settlement",label:"Liquidação automática dos palpites (5 min)",
        rows:by("scheduled_settlement"),expectedEveryMs:5*MIN,now,backoff:null}),
      // Research job: paper ledger, bankrolls, odds series, shadow challengers and the ML
      // backup dispatcher. If it stops, the banks freeze silently (designer review).
      assessJob({id:"scheduled_research",label:"Pesquisa, bancas e série de odds (5 min)",rows:by("scheduled_research"),expectedEveryMs:5*MIN,now,backoff:null}),
      assessJob({id:"model_agents",label:"Agentes de dados (4 h)",rows:by("model_agents","roster_discovery"),expectedEveryMs:240*MIN,now,backoff:null}),
    ];
    checks.push(assessFixtureFreshness((fixtures.data??[]) as any[],now));
    const backlog=[...(pendingOpinions.data??[]),...(pendingPicks.data??[])]
      .filter((r:any)=>r.match?.winner_team_id).map((r:any)=>r.match.updated_at as string|null);
    checks.push(assessSettlementBacklog(pendingOpinions.error||pendingPicks.error?[]:backlog,now));
    if(pendingOpinions.error||pendingPicks.error){
      checks[checks.length-1]={...checks[checks.length-1]!,state:"degraded",summary:"Não foi possível conferir pendências."};
    }
    const auth=(agentRun.data?.[0] as any)?.details?.faceitAuth;
    const verifiedIds=(faceitLinks.data??[]) as Array<{entity_id:string;entity_type:string}>;
    checks.push(assessFaceit({
      configured:Boolean(process.env.FACEIT_API_KEY),
      authenticated:auth?typeof auth.authenticated==="boolean"?auth.authenticated:null:null,
      probeAt:auth?.checkedAt??null,verifiedLinks:verifiedIds.length,
      pendingCandidates:candidates.count??0,snapshots:(pSnaps.count??0)+(tSnaps.count??0),
      webhookEvents:webhooks.count??0,lastWebhookAt:lastWebhook.data?.[0]?.received_at??null,
    }));
    if(!oddsProbe||now-oddsProbe.at>2*MIN){
      try{
        const {loadMarkets}=await import("@/lib/polymarket/market-data.server");
        const events=await loadMarkets();
        oddsProbe={at:now,ok:true,markets:events.length,issue:null};
      }catch(error){
        oddsProbe={at:now,ok:false,markets:0,issue:error instanceof Error?error.message:"Falha"};
      }
    }
    checks.push(assessOddsFeed({ok:oddsProbe.ok,checkedAt:new Date(oddsProbe.at).toISOString(),
      markets:oddsProbe.markets,issue:oddsProbe.issue}));

    // Evidence coverage for upcoming fixtures in the next 48h (distinct ids).
    const upcoming=((fixtures.data??[]) as any[]).filter(f=>f.status==="upcoming"&&Date.parse(f.scheduled_at)>=now);
    const teamIds=[...new Set(upcoming.flatMap(f=>[f.team1_id,f.team2_id]).filter(Boolean))] as string[];
    const rosterRes=teamIds.length?await db.from("pandascore_roster_observations")
      .select("team_id,observed_at,player_ids,source_url").in("team_id",teamIds).limit(5000):{data:[],error:null};
    const allRoster=await db.from("pandascore_roster_observations").select("team_id",{count:"exact"}).limit(5000);
    const obs:RosterObservation[]=((rosterRes.data??[]) as any[]).map(r=>({teamId:r.team_id,
      observedAt:r.observed_at,playerIds:r.player_ids??[],sourceUrl:r.source_url}));
    const lc=lineupCoverage(upcoming.map(f=>({id:f.id,team1Id:f.team1_id,team2Id:f.team2_id,scheduledAt:f.scheduled_at})),obs);
    const faceitTeams=new Set(verifiedIds.filter(v=>v.entity_type==="team").map(v=>v.entity_id));
    const evidence:EvidenceCoverage={window:"próximas 48 h",fixtures:lc.fixtures,lineupBoth:lc.bothKnown,
      lineupOne:lc.oneKnown,lineupNone:lc.none,lineupConflicts:lc.conflicts,lineupFutureOnly:lc.futureOnly,
      faceitBoth:new Set(upcoming.filter(f=>faceitTeams.has(f.team1_id)&&faceitTeams.has(f.team2_id)).map(f=>f.id)).size,
      mapRows:mapRows.count??0,rosterObservations:allRoster.count??0,
      teamsWithRoster:new Set(((allRoster.data??[]) as any[]).map(r=>r.team_id)).size,
      verifiedFaceitIds:verifiedIds.length};
    return {checkedAt:new Date(now).toISOString(),overall:worstState(checks),
      checks:isAdmin?checks:checks.map(c=>({...c,issue:null})),evidence,isAdmin:Boolean(isAdmin)};
  });

export type ReviewedOpinion={id:string;matchId:string;team1Name:string;team2Name:string;format:string|null;
  scheduledAt:string;settledAt:string|null;evidenceLevel:number;review:OpinionReview};
export type PostgameDashboard={
  all:FormatReport;formats:FormatReport[];reviews:ReviewedOpinion[];
  /** Abstentions whose fixture has no official final score yet (not reviews). */
  awaitingAbstentions:ReviewedOpinion[];
  forecastExcluded:number;forecastSource:string;
};

/** Post-game evaluation from immutable records only (RLS as the member). */
export const getPostgameReport=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<PostgameDashboard>=>{
    const db=context.supabase as any;
    const [ops,preds]=await Promise.all([
      db.from("pregame_opinions")
        .select("id,match_id,team1_id,team2_id,picked_team_id,kind,evidence_level,evidence,inputs,outcome,recorded_at,scheduled_at,settled_at,match:matches(format,status,team1_score,team2_score)")
        .order("scheduled_at",{ascending:false}).limit(5000),
      db.from("predictions")
        .select("id,created_at,team1_win_prob,actual_winner_team_id,is_pre_match,match:matches(team1_id,format,scheduled_at,status)")
        .eq("is_pre_match",true).not("actual_winner_team_id","is",null).limit(5000),
    ]);
    if(ops.error||preds.error)throw new Error("Relatório pós-jogo indisponível no momento.");
    const opinions=(ops.data??[]) as any[];
    let excluded=0;
    const forecasts=((preds.data??[]) as any[]).flatMap(p=>{
      const m=p.match;
      const p1=Number(p.team1_win_prob);
      // Only forecasts saved before the planned kickoff with a known side.
      if(!m||!m.scheduled_at||!(Date.parse(p.created_at)<Date.parse(m.scheduled_at))||!Number.isFinite(p1)){excluded++;return [];}
      return [{p:p1,outcome:(p.actual_winner_team_id===m.team1_id?1:0) as 0|1,format:m.format??null}];
    });
    const report=postgameReport(opinions.map(o=>({outcome:o.outcome,format:o.match?.format??null,kind:o.kind})),forecasts);
    const settled=opinions.filter(o=>o.outcome!=="pending").slice(0,40);
    const teamIds=[...new Set(settled.flatMap(o=>[o.team1_id,o.team2_id]))];
    const {data:teams}=teamIds.length?await db.from("teams").select("id,name").in("id",teamIds):{data:[]};
    const name=new Map(((teams??[]) as any[]).map(t=>[t.id,t.name as string]));
    const reviews:ReviewedOpinion[]=settled.flatMap(o=>{
      const review=reviewOpinion({outcome:o.outcome,pickedTeamId:o.picked_team_id,team1Id:o.team1_id,
        team2Id:o.team2_id,team1Name:name.get(o.team1_id)??"Equipe A",team2Name:name.get(o.team2_id)??"Equipe B",
        kind:o.kind,evidenceLevel:o.evidence_level,evidence:o.evidence,inputs:o.inputs,
        recordedAt:o.recorded_at,scheduledAt:o.scheduled_at,
        team1Score:o.match?.team1_score??null,team2Score:o.match?.team2_score??null,
        matchStatus:o.match?.status??null});
      return review?[{id:o.id,matchId:o.match_id,team1Name:name.get(o.team1_id)??"Equipe A",
        team2Name:name.get(o.team2_id)??"Equipe B",format:o.match?.format??null,
        scheduledAt:o.scheduled_at,settledAt:o.settled_at,evidenceLevel:o.evidence_level,review}]:[];
    });
    return {...report,reviews:reviews.filter(r=>!r.review.awaitingResult).slice(0,20),
      awaitingAbstentions:reviews.filter(r=>r.review.awaitingResult).slice(0,20),forecastExcluded:excluded,
      forecastSource:"Previsões pré-jogo do modelo com resultado oficial (tabela de previsões)."};
  });
