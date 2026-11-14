import { consensusElite } from "@/lib/engine/consensus";
import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import type {EvidenceLevel} from "@/lib/engine/evidence-level";
import {summarizeByFormat,ledgerCoverage,type FormatSummary} from "@/lib/engine/ledger-summary";
import {filterOpinions,opinionStats,statsByKind,statsByProbabilityBand,recordedOpinionProbability,statusMatches,winrateSeries,
  type OpinionFilters,type OpinionLite,type OpinionStatsView,type ProbabilityBandStats} from "@/lib/opinion-ledger-view";

const PERIODS=["7d","30d","90d","all"] as const;
const STATUSES=["all","pending","won","lost","void","abstained"] as const;
export type OpinionStatus=typeof STATUSES[number];
export type OpinionStats=OpinionStatsView;
export type OpinionRow={
  id:string;matchId:string;team1Name:string;team2Name:string;pickedTeamName:string|null;
  kind:string;basis:string|null;evidenceLevel:EvidenceLevel;summary:string;evidence:string[];
  recordedAt:string;scheduledAt:string;settledAt:string|null;
  outcome:"pending"|"won"|"lost"|"void"|"abstained";
  matchStatus:string|null;format:string|null;score:string|null;tournament:string|null;
  referenceOdds:number|null;referenceOddsSource:string|null;referenceOddsCapturedAt:string|null;
  /** Frozen model percentage for selected side, null for form / no model. */
  probability:number|null;
  /** Raw chosen-side fraction used for confidence bands, before UI rounding. */
  recordedProbability:number|null;
};
export type ReconcileRun={jobType:string;status:string;startedAt:string;finishedAt:string|null;
  settled:number|null;issues:string[]};
export type OpinionCoverage={eligible:number;withPick:number;withoutPick:number;pct:number|null;since:string|null};
export type OpinionDashboard={ready:boolean;stats:OpinionStats;rows:OpinionRow[];totalRows:number;page:number;
  byFormat:FormatSummary[];coverage:OpinionCoverage|null;isAdmin:boolean;
  byKind:Array<{kind:string;label:string;stats:OpinionStatsView}>;
  byConfidence:ProbabilityBandStats[];
  series:Array<{n:number;at:string;won:number;lost:number;winrate:number}>;
  /** Closing-line value of the counted picks (Polymarket odds time series). */
  clv?:import("@/lib/engine/clv").ClvSummary|null;
  /** Polymarket-only signals (no official fixture): counted apart, never in this winrate. */
  signals:{selections:number;abstained:number}|null;
  lastReconciledAt:string|null;recentFailures:number;runs:ReconcileRun[];
  /** Picks left out of this scoreboard because they were recorded without a real odd. */
  withoutOdd?:number};

/** Last reconciler runs (admin-only log table, read with service access;
 * members only get the timestamp and failure count, admins the details). */
async function reconcileStatus(isAdmin:boolean){
  try{
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data}=await supabaseAdmin.from("data_sync_logs")
      .select("job_type,status,started_at,finished_at,error_message,details")
      .or("job_type.like.scheduled%,job_type.eq.manual_settlement")
      .order("started_at",{ascending:false}).limit(12);
    const rows=(data??[]) as any[];
    const ok=rows.find(r=>r.details?.settlement&&r.finished_at);
    const runs:ReconcileRun[]=isAdmin?rows.slice(0,8).map(r=>{
      const st=r.details?.settlement;
      return {jobType:r.job_type,status:r.status,startedAt:r.started_at,finishedAt:r.finished_at,
        settled:st?Number(st.botPicksSettled??0)+Number(st.opinionsSettled??0)+Number(st.catalogSettled??0):null,
        issues:[...(Array.isArray(st?.issues)?st.issues:[]),...(r.error_message?[String(r.error_message)]:[])]
          .map((x:unknown)=>String(x).slice(0,200)).slice(0,4)};
    }):[];
    return {lastReconciledAt:ok?.finished_at??null,
      recentFailures:rows.filter(r=>r.status==="error"||r.status==="partial").length,runs};
  }catch{return {lastReconciledAt:null,recentFailures:0,runs:[]};}
}

const FORMATS=["all","BO1","BO3","BO5"] as const;
const KINDS=["all","recorded_model","consensus","consensus_elite","ml","ensemble","moderate","lean","exploratory_form","preliminary"] as const;
type HistoryInput={period:typeof PERIODS[number];status:OpinionStatus;page:number;
  format?:typeof FORMATS[number];kind?:typeof KINDS[number];q?:string;from?:string|null;to?:string|null};
const isoOrNull=(v:unknown)=>{
  if(v===undefined||v===null||v==="")return null;
  if(typeof v!=="string"||v.length>40||!Number.isFinite(Date.parse(v)))throw new Error("Filtros inválidos.");
  return new Date(v).toISOString();
};

/** Every recorded opinion in the period, with the fields the filters need.
 * One paged read per refresh; counts, chart and list all derive from it. */
async function loadOpinionLites(db:any,since:string|null){
  const raw:any[]=[];
  for(let from=0;from<50_000;from+=1000){
    let page=db.from("pregame_opinions")
      .select("id,outcome,kind,basis,recorded_probability1:inputs->probability1,recorded_consensus1:inputs->consensusP1,picked_team_id,recorded_at,match_id,team1_id,team2_id,scheduled_at,settled_at,reference_odds,match:matches(format,tournament:tournaments(name))")
      .order("id",{ascending:true}).range(from,from+999);
    if(since)page=page.gte("scheduled_at",since);
    const {data:chunk,error}=await page;
    if(error)return {error,rows:[] as any[],names:new Map<string,string>(),withoutOdd:0};
    raw.push(...(chunk??[]));
    if((chunk??[]).length<1000)break;
  }
  const ids=[...new Set<string>(raw.flatMap((r:any)=>[r.team1_id,r.team2_id]).filter(Boolean))];
  const names=new Map<string,string>();
  for(let i=0;i<ids.length;i+=200){
    const {data}=await db.from("teams").select("id,name").in("id",ids.slice(i,i+200));
    for(const t of data??[])names.set(t.id,t.name);
  }
  // Owner, 2026-11-11: the scoreboard counts only picks recorded with a real Polymarket odd.
  // Picks without one stay in the ledger (append-only) but leave every total, chart and list here.
  const rows=raw.filter((r:any)=>!r.picked_team_id||Number(r.reference_odds)>1);
  return {error:null,rows,names,withoutOdd:raw.length-rows.length};
}

export const getPregameOpinionHistory=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((i:HistoryInput)=>{
    if(!i||!PERIODS.includes(i.period)||!STATUSES.includes(i.status)||
      !Number.isInteger(i.page)||i.page<0||i.page>200)throw new Error("Filtros inválidos.");
    const format=i.format??"all";const kind=i.kind??"all";
    if(!FORMATS.includes(format)||!KINDS.includes(kind))throw new Error("Filtros inválidos.");
    const q=typeof i.q==="string"?i.q.slice(0,60):"";
    return {period:i.period,status:i.status,page:i.page,format,kind,q,from:isoOrNull(i.from),to:isoOrNull(i.to)};
  })
  .handler(async({context,data}):Promise<OpinionDashboard>=>{
    // The only viewer-dependent part is the admin flag (run details and CLV are
    // admin-only), so it is part of the key; everything else reads tables every
    // signed-in user reads with RLS `true` (pregame_opinions, matches, teams,
    // tournaments, bot_catalog_signals) or the admin-only log through the service
    // role. Unfiltered views (no search/date: the Painel, rail, summary and the
    // default list) go through the shared cache (bounded key space); a search or a
    // date range is computed directly (performance review round 2, 2026-11-09).
    const {data:adminFlag}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
    const isAdmin=adminFlag===true;
    if(data.q||data.from||data.to)return opinionDashboard(context.supabase,data,isAdmin);
    const {sharedCached}=await import("@/lib/shared-cache.server");
    return sharedCached("opinions:v1:"+(isAdmin?"admin":"member")+":"+[data.period,data.status,data.page,data.format,data.kind].join(":"),
      {ttlMs:OPINION_HISTORY_CACHE_MS,staleMs:5*60_000},()=>opinionDashboard(context.supabase,data,isAdmin));
  });

/** Shared-cache freshness of the pick ledger views: the list's own refetch interval. */
export const OPINION_HISTORY_CACHE_MS=30_000;

type HistoryData={period:typeof PERIODS[number];status:OpinionStatus;page:number;
  format:typeof FORMATS[number];kind:typeof KINDS[number];q:string;from:string|null;to:string|null};

async function opinionDashboard(supabase:any,data:HistoryData,isAdmin:boolean):Promise<OpinionDashboard>{
    const context={supabase};
    const db=context.supabase as any;
    const now=Date.now();
    const since=data.period==="all"?null:new Date(now-
      (data.period==="7d"?7:data.period==="30d"?30:90)*86400_000).toISOString();
    const emptyStats=opinionStats([]);
    const empty={byFormat:[],byKind:[],byConfidence:[],series:[],coverage:null,isAdmin:false,lastReconciledAt:null,recentFailures:0,runs:[],signals:null};
    const loaded=await loadOpinionLites(db,since);
    if(loaded.error){
      if(["42P01","PGRST205"].includes(loaded.error.code??""))return {ready:false,stats:emptyStats,rows:[],totalRows:0,page:data.page,...empty};
      throw new Error("Não foi possível ler os palpites registrados.");
    }
    // Official WinRate = picks recorded before the game WITH a real Polymarket odd
    // (owner, 2026-11-11); `loadOpinionLites` already left the others out.
    const lites:(OpinionLite&{matchId:string})[]=loaded.rows.map((r:any)=>({
      // Moderate picks are their own group (separate WinRate from the validated model).
      id:r.id,matchId:r.match_id,outcome:r.outcome,kind:r.basis==="moderate"?"moderate":r.basis==="consensus"?"consensus":r.basis==="ml"?"ml":r.basis==="ensemble"?"ensemble":r.basis==="lean"?"lean":r.kind,format:r.match?.format??null,
      scheduledAt:r.scheduled_at,settledAt:r.settled_at,
      team1Name:loaded.names.get(r.team1_id)??"Equipe 1",team2Name:loaded.names.get(r.team2_id)??"Equipe 2",
      tournament:r.match?.tournament?.name??null,
      referenceOdds:r.reference_odds===null||r.reference_odds===undefined?null:Number(r.reference_odds),
      recordedProbability:recordedOpinionProbability({...r,inputs:{probability1:r.recorded_probability1}},now),
      elite:r.basis==="consensus"&&consensusElite(Number(r.recorded_probability1),Number(r.recorded_consensus1)),
    }));
    const filters:OpinionFilters={format:data.format,kind:data.kind,q:data.q,from:data.from,to:data.to};
    const scoped=filterOpinions(lites,filters);
    const stats=opinionStats(scoped);
    const byFormat=summarizeByFormat(scoped.map(r=>({outcome:r.outcome,format:r.format}))).formats;
    // Coverage: finished fixtures since the ledger's first record (never the
    // historical games played before any pick existed). Period only.
    let coverage:OpinionCoverage|null=null;
    const {data:first}=await db.from("pregame_opinions").select("scheduled_at")
      .order("scheduled_at",{ascending:true}).limit(1);
    const ledgerStart:string|null=first?.[0]?.scheduled_at??null;
    if(ledgerStart){
      const start=since&&since>ledgerStart?since:ledgerStart;
      const {data:done}=await db.from("matches").select("id").eq("status","finished")
        .not("team1_id","is",null).not("team2_id","is",null)
        .gte("scheduled_at",start).lte("scheduled_at",new Date().toISOString()).limit(5000);
      const picked=lites.filter(r=>r.outcome!=="abstained").map(r=>r.matchId);
      coverage={...ledgerCoverage((done??[]).map((m:any)=>m.id),picked),since:start};
    }
    const signalCount=(abstained:boolean)=>{
      let c=db.from("bot_catalog_signals").select("id",{count:"exact",head:true}).eq("mode","ai");
      c=abstained?c.eq("outcome","abstained"):c.neq("outcome","abstained");
      if(since)c=c.gte("scheduled_at",since);
      return c;
    };
    const [sel,abs]=await Promise.all([signalCount(false),signalCount(true)]);
    const recon=await reconcileStatus(isAdmin);
    const signals=sel.error||abs.error?null:{selections:sel.count??0,abstained:abs.count??0};
    const listed=scoped.filter(r=>statusMatches(r.outcome,data.status))
      .sort((a,b)=>Date.parse(b.scheduledAt)-Date.parse(a.scheduledAt)||a.id.localeCompare(b.id));
    const pageLites=listed.slice(data.page*30,data.page*30+30);
    const pageIds=pageLites.map(r=>r.id);
    const [full,matches]=await Promise.all([
      pageIds.length?db.from("pregame_opinions").select("*").in("id",pageIds):{data:[],error:null},
      pageIds.length?context.supabase.from("matches").select("id,status,format,team1_score,team2_score")
        .in("id",[...new Set(pageLites.map(r=>r.matchId))]):{data:[]},
    ]);
    if(full.error)throw new Error("Não foi possível ler os palpites registrados.");
    const byId=new Map<string,any>((full.data??[]).map((r:any)=>[r.id,r]));
    const match=new Map<string,any>((matches.data??[]).map((m:any)=>[m.id,m]));
    // CLV: recorded odd vs the last pre-kickoff Polymarket tick of the same side.
    // Aggregate only, read server-side (the ticks table is admin-only plumbing).
    // Owner-only metric: the public product shows the all-picks WinRate without ROI.
    let clvSummary:import("@/lib/engine/clv").ClvSummary|null=null;
    if(isAdmin)try{
      const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
      const {clv,summarizeClv,fairPrice}=await import("@/lib/engine/clv");
      const byMatch=new Map<string,any>(loaded.rows.filter((r:any)=>Number(r.reference_odds)>1&&(r.outcome==="won"||r.outcome==="lost")).map((r:any)=>[r.match_id,r]));
      const scopedIds=new Set(scoped.map(x=>x.matchId));
      const ids=[...byMatch.keys()].filter(id=>scopedIds.has(id));
      const vals:(number|null)[]=[];
      for(let i=0;i<ids.length;i+=150){
        const [{data:ticks},{data:kicks}]=await Promise.all([
          (supabaseAdmin as any).from("polymarket_odds_ticks").select("match_id,observed_at,team1_id,team1_ask,team2_ask,team1_bid,team2_bid")
            .in("match_id",ids.slice(i,i+150)).order("observed_at",{ascending:false}).limit(5000),
          (supabaseAdmin as any).from("matches").select("id,scheduled_at").in("id",ids.slice(i,i+150))]);
        // Real start (PandaScore begin_at): ticks of a late start (migration 0070) after it never close.
        const kickOf=new Map<string,number>((kicks??[]).map((m:any)=>[m.id,Date.parse(m.scheduled_at??"")]));
        // Closing price = last REAL book (midpoint, tight spread); empty books are not prices.
        const close=new Map<string,number>();
        for(const t of ticks??[]){
          if(close.has(t.match_id))continue;
          const k=kickOf.get(t.match_id);
          if(!(k!==undefined&&Number.isFinite(k)&&Date.parse(t.observed_at)<k))continue;
          const r=byMatch.get(t.match_id);if(!r)continue;
          const one=r.picked_team_id===t.team1_id;
          const p=fairPrice({at:0,bid:Number(one?t.team1_bid:t.team2_bid),ask:Number(one?t.team1_ask:t.team2_ask)});
          if(p!=null)close.set(t.match_id,p);
        }
        for(const [id,p] of close)vals.push(clv(Number(byMatch.get(id).reference_odds),p));
      }
      clvSummary=summarizeClv(vals);
    }catch{clvSummary=null;}
    return {ready:true,withoutOdd:loaded.withoutOdd,stats,clv:clvSummary,totalRows:listed.length,page:data.page,byFormat,byKind:statsByKind(scoped),byConfidence:statsByProbabilityBand(scoped),
      series:winrateSeries(scoped),coverage,isAdmin,signals,...recon,rows:pageLites.flatMap(l=>{
      const r=byId.get(l.id);if(!r)return [];
      const m=match.get(r.match_id);
      return [{
        id:r.id,matchId:r.match_id,team1Name:l.team1Name,team2Name:l.team2Name,
        pickedTeamName:r.picked_team_id?loaded.names.get(r.picked_team_id)??null:null,
        kind:r.kind,basis:r.basis,evidenceLevel:Math.max(0,Math.min(3,Number(r.evidence_level)||0)) as EvidenceLevel,
        summary:r.summary,evidence:Array.isArray(r.evidence)?r.evidence.filter((x:unknown)=>typeof x==="string"):[],
        recordedAt:r.recorded_at,scheduledAt:r.scheduled_at,settledAt:r.settled_at,outcome:r.outcome,
        matchStatus:m?.status??null,format:m?.format??null,tournament:l.tournament,
        score:m&&m.status==="finished"&&Number.isInteger(m.team1_score)?m.team1_score+" : "+m.team2_score:null,
        referenceOdds:r.reference_odds===null?null:Number(r.reference_odds),
        probability:l.recordedProbability==null?null:Math.round(l.recordedProbability*1000)/10,
        recordedProbability:l.recordedProbability??null,
        referenceOddsSource:r.reference_odds_source,referenceOddsCapturedAt:r.reference_odds_captured_at,
      }];
    })};
}
