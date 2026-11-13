import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {BOT_MODES,type BotMode} from "@/lib/engine/bot-winrate";
import {missingBotLedgerSchema} from "@/lib/bot-ledger-errors";
import {gradeEvidence,type EvidenceLevel} from "@/lib/engine/evidence-level";
import {summarizeByFormat,type FormatSummary} from "@/lib/engine/ledger-summary";
import {pricedBotStats} from "@/lib/bot-priced-stats";

const PAGE_SIZE=30;
const PERIODS=["7d","30d","90d","all"] as const;
export type BotPeriod=typeof PERIODS[number];
const STATUSES=["all","pending","won","lost","void"] as const;
export type BotStatusFilter=typeof STATUSES[number];
/** Honest separation of what is stored: only bot_picks are official picks. */
export type LedgerOverview={
  predictions:{total:number;resolved:number;pending:number};
  catalog:{selections:number;abstained:number};
};
export type BotStat={
  mode:BotMode;total:number;pending:number;wins:number;losses:number;voids:number;
  winrate:number|null;units:number;staked:number;roi:number|null;
  bankroll:number;drawdown:number;averageOdds:number|null;averageStake:number|null;
};
export type BotHistoryRow={
  id:string;mode:BotMode;matchId:string;matchName:string;format:string|null;
  matchStatus:string|null;
  matchScheduledAt:string|null;predictedTeamName:string;
  createdAt:string;resolvedAt:string|null;outcome:"pending"|"won"|"lost"|"void";
  probability:number;odds:number|null;oddsSource:string|null;
  oddsCapturedAt:string|null;units:number;profit:number|null;
  reasoning:string;evidence:string[];modelVersion:string;
  score:string|null;stakeReason:string;
  evidenceLevel:EvidenceLevel;evidenceReasons:string[];
  postgameReview:{summary:string;confirmedMaps:Array<{map:string;team1Score:number;team2Score:number}>;
    missingEvidence:string[];calendarNotes:string[]}|null;
};
export type BotWinratePayload={
  ready:boolean;reason:string|null;
  stats:Record<BotMode,BotStat>;
  mode:BotMode;period:BotPeriod;page:number;totalRows:number;
  status:BotStatusFilter;ledger:LedgerOverview|null;
  history:BotHistoryRow[];checkedAt:string;
  /** Selected mode, split by series format (winrate ignores voids/pending). */
  byFormat:FormatSummary[];
};

const zero=(mode:BotMode):BotStat=>({
  mode,total:0,pending:0,wins:0,losses:0,voids:0,
  winrate:null,units:0,staked:0,roi:null,bankroll:100,drawdown:0,
  averageOdds:null,averageStake:null,
});
const emptyStats=():Record<BotMode,BotStat>=>({
  ai:zero("ai"),sniper:zero("sniper"),analyst:zero("analyst"),underdog:zero("underdog"),
});
const number=(v:unknown,fall=0)=>{
  const n=typeof v==="number"?v:typeof v==="string"?Number(v):NaN;
  return Number.isFinite(n)?n:fall;
};
const optionalNumber=(v:unknown):number|null=>
  v===null||v===undefined?null:number(v,NaN);

export const getBotWinrateDashboard=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{mode:BotMode;period:BotPeriod;page:number;status?:BotStatusFilter})=>{
    if(!BOT_MODES.includes(input?.mode)||!PERIODS.includes(input?.period)||
      !Number.isInteger(input?.page)||input.page<0||input.page>200||
      (input.status!==undefined&&!STATUSES.includes(input.status)))
      throw new Error("Filtro Bot WinRate inválido.");
    return {...input,status:input.status??"all"};
  })
  .handler(async({context,data}):Promise<BotWinratePayload>=>{
    // Identical for every signed-in viewer (bot_picks, bot_pick_reviews, predictions,
    // bot_catalog_signals and the SECURITY INVOKER bot_winrate_metrics() are readable
    // by all signed-in users with RLS `true`; nothing depends on the caller), so one
    // computation per filter set and BOT_WINRATE_CACHE_MS serves everyone, across
    // isolates (shared-cache.server.ts; performance review round 2, 2026-11-09).
    const {sharedCached}=await import("@/lib/shared-cache.server");
    return sharedCached("bot-winrate:v2:"+[data.mode,data.period,data.status,data.page].join(":"),
      {ttlMs:BOT_WINRATE_CACHE_MS,staleMs:10*60_000},()=>botWinrateDashboard(context.supabase,data));
  });

/** Shared-cache freshness of the Bot WinRate ledger tab: its own refetch interval. */
export const BOT_WINRATE_CACHE_MS=60_000;

async function botWinrateDashboard(supabase:any,data:{mode:BotMode;period:BotPeriod;page:number;status:BotStatusFilter}):Promise<BotWinratePayload>{
    const context={supabase};
    const now=Date.now();
    const base:BotWinratePayload={
      ready:false,
      reason:"Banco do Bot WinRate ainda não ativado.",
      stats:emptyStats(),mode:data.mode,period:data.period,
      page:data.page,totalRows:0,history:[],status:data.status,ledger:null,
      checkedAt:new Date(now).toISOString(),byFormat:[],
    };
    const since=data.period==="all"?null:new Date(
      now-(data.period==="7d"?7:data.period==="30d"?30:90)*86400_000,
    ).toISOString();
    // RLS-enabled database reads as the signed-in viewer, not service role.
    // Supabase schema type generation will follow the database migration.
    const db=context.supabase as any;
    const {data:metrics,error:metricsError}=await db.rpc("bot_winrate_metrics",{p_since:since});
    if(metricsError){
      if(missingBotLedgerSchema(metricsError))return base;
      throw new Error("Falha ao consultar o desempenho dos bots.");
    }
    // Only picks with a real pre-game odd count (owner, 2026-11-13); the RPC above still runs
    // so a missing ledger schema keeps its empty state.
    void metrics;
    const stats=emptyStats();
    let pricedQuery=db.from("bot_picks").select("mode,outcome,odds_decimal,stake_units,profit_units,created_at").gt("odds_decimal",1);
    if(since)pricedQuery=pricedQuery.gte("created_at",since);
    const {data:pricedRows,error:pricedError}=await pricedQuery.limit(10000);
    if(pricedError)throw new Error("Falha ao consultar o desempenho dos bots.");
    for(const mode of BOT_MODES){
      const rows=(pricedRows??[]).filter((r:any)=>r.mode===mode).map((r:any)=>({mode,outcome:r.outcome,
        odds:optionalNumber(r.odds_decimal),stake:optionalNumber(r.stake_units),profit:optionalNumber(r.profit_units),createdAt:String(r.created_at)}));
      stats[mode]={mode,...pricedBotStats(rows)};
    }

    let formatQuery=db.from("bot_picks")
      .select("outcome,stake_units,profit_units,match:matches(format)").eq("mode",data.mode).gt("odds_decimal",1);
    if(since)formatQuery=formatQuery.gte("created_at",since);
    const {data:formatRows,error:formatError}=await formatQuery.limit(10000);
    if(formatError)throw new Error("Falha ao separar o desempenho por formato.");
    const byFormat=summarizeByFormat((formatRows??[]).map((r:any)=>({
      outcome:r.outcome,format:r.match?.format??null,
      stake:optionalNumber(r.stake_units),profit:optionalNumber(r.profit_units),
    }))).formats;

    let query=db.from("bot_picks")
      .select("id,mode,match_id,prediction_id,predicted_team_id,created_at,scheduled_at,model_version,model_probability,reason,evidence,odds_decimal,odds_source,odds_captured_at,stake_units,stake_reason,outcome,settled_at,profit_units",{count:"exact"})
      .eq("mode",data.mode).gt("odds_decimal",1);
    if(since)query=query.gte("created_at",since);
    if(data.status!=="all")query=query.eq("outcome",data.status);
    const {data:rows,count,error:rowsError}=await query
      .order("created_at",{ascending:false})
      .range(data.page*PAGE_SIZE,(data.page+1)*PAGE_SIZE-1);
    if(rowsError)throw new Error("Falha ao consultar o histórico do bot.");
    const matchesById=new Map<string,any>();
    const teamNames=new Map<string,string>();
    const matchIds:string[]=[...new Set<string>((rows??[]).map((r:{match_id:string})=>r.match_id))];
    if(matchIds.length){
      const {data:matches,error:matchError}=await context.supabase.from("matches")
        .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
        .in("id",matchIds);
      if(matchError)throw new Error("Falha ao identificar as partidas registradas.");
      for(const m of matches??[]){
        matchesById.set(m.id,m);
        if(m.team1_id)teamNames.set(m.team1_id,m.team1?.name??"Equipe 1");
        if(m.team2_id)teamNames.set(m.team2_id,m.team2?.name??"Equipe 2");
      }
    }
    const pickIds:string[]=(rows??[]).map((p:any)=>p.id);
    let reviewsById=new Map<string,any>();
    if(pickIds.length){
      const {data:reviews,error:reviewError}=await db.from("bot_pick_reviews")
        .select("pick_id,summary,observed,missing_evidence").in("pick_id",pickIds);
      // Review migration is optional: do not hide an otherwise valid pick
      // history. Authentication, RLS and unexpected query errors still fail.
      if(reviewError&&!missingBotLedgerSchema(reviewError))
        throw new Error("Falha ao consultar análises pós-jogo.");
      if(!reviewError)
        reviewsById=new Map((reviews??[]).map((x:any)=>[x.pick_id,x]));
    }
    // Data quality of the immutable forecast behind each pick (sample sizes).
    const qualityByPrediction=new Map<string,any>();
    const predictionIds=[...new Set<string>((rows??[]).map((r:any)=>r.prediction_id).filter(Boolean))];
    if(predictionIds.length){
      const {data:preds}=await context.supabase.from("predictions")
        .select("id,data_quality").in("id",predictionIds);
      for(const x of preds??[])qualityByPrediction.set(x.id,x.data_quality);
    }
    const history:BotHistoryRow[]=(rows??[]).map((p:any)=>{
      const m=matchesById.get(p.match_id);
      const score=m&&m.status==="finished"&&
        Number.isInteger(m.team1_score)&&Number.isInteger(m.team2_score)
        ?m.team1_score+" : "+m.team2_score:null;
      const r=reviewsById.get(p.id);
      const q=qualityByPrediction.get(p.prediction_id)??{};
      const g1=number(q?.team1Games),g2=number(q?.team2Games);
      // Graded only with what the pick stored before kickoff. No ranking or
      // line-up was frozen with it, so no independent corroboration exists.
      const grade=gradeEvidence({
        side:m&&p.predicted_team_id===m.team2_id?"team2":"team1",
        kind:"recorded_model",
        form1:{played:g1,last90Days:{played:g1}},form2:{played:g2,last90Days:{played:g2}},
        h2hTotal:0,rank1:null,rank2:null,rankingDate:null,
        asOf:Date.parse(p.scheduled_at),modelValidated:false,
      });
      const calendarNotes=Array.isArray(r?.observed?.calendarBeforeKickoff?.evidence)
        ?r.observed.calendarBeforeKickoff.evidence.filter((x:unknown)=>typeof x==="string"):[];
      const confirmedMaps=Array.isArray(r?.observed?.confirmedMaps)
        ?r.observed.confirmedMaps.filter((x:any)=>typeof x.map==="string"&&
          Number.isInteger(x.team1Score)&&Number.isInteger(x.team2Score)):[];
      return {
        id:p.id,mode:p.mode,matchId:p.match_id,
        matchName:m?(m.team1?.name??"A definir")+" vs "+(m.team2?.name??"A definir"):"Partida registrada",
        matchStatus:m?.status??null,
        format:m?.format??null,matchScheduledAt:m?.scheduled_at??null,
        predictedTeamName:teamNames.get(p.predicted_team_id)??"Equipe registrada",
        createdAt:p.created_at,resolvedAt:p.settled_at??null,
        outcome:p.outcome,probability:number(p.model_probability),
        odds:optionalNumber(p.odds_decimal),
        oddsSource:p.odds_source??null,oddsCapturedAt:p.odds_captured_at??null,
        units:number(p.stake_units),profit:optionalNumber(p.profit_units),
        reasoning:p.reason,evidence:Array.isArray(p.evidence)
          ?p.evidence.filter((v:unknown)=>typeof v==="string").slice(0,8):[],
        modelVersion:p.model_version,score,stakeReason:p.stake_reason,
        evidenceLevel:grade.level,evidenceReasons:grade.reasons,
        postgameReview:r?{
          summary:r.summary,confirmedMaps,calendarNotes,
          missingEvidence:Array.isArray(r.missing_evidence)
            ?r.missing_evidence.filter((v:unknown)=>typeof v==="string"):[],
        }:null,
      };
    });
    const head=(table:string)=>db.from(table).select("id",{count:"exact",head:true});
    const [pAll,pRes,cSel,cAbs]=await Promise.all([
      head("predictions"),
      head("predictions").not("resolved_at","is",null),
      head("bot_catalog_signals").neq("outcome","abstained"),
      head("bot_catalog_signals").eq("outcome","abstained"),
    ]);
    const ledger:LedgerOverview|null=[pAll,pRes,cSel,cAbs].some((x:any)=>x.error)?null:{
      predictions:{total:pAll.count??0,resolved:pRes.count??0,pending:(pAll.count??0)-(pRes.count??0)},
      catalog:{selections:cSel.count??0,abstained:cAbs.count??0},
    };
    return {
      ...base,ready:true,reason:null,stats,totalRows:count??0,history,ledger,byFormat,
    };
}
