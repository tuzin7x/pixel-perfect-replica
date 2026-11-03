import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import type {EvidenceLevel} from "@/lib/engine/evidence-level";
import {summarizeByFormat,ledgerCoverage,type FormatSummary} from "@/lib/engine/ledger-summary";

const PERIODS=["7d","30d","90d","all"] as const;
const STATUSES=["all","pending","won","lost","void","abstained"] as const;
export type OpinionStatus=typeof STATUSES[number];
export type OpinionStats={total:number;won:number;lost:number;pending:number;voids:number;abstained:number;winrate:number|null};
export type OpinionRow={
  id:string;matchId:string;team1Name:string;team2Name:string;pickedTeamName:string|null;
  kind:string;basis:string|null;evidenceLevel:EvidenceLevel;summary:string;evidence:string[];
  recordedAt:string;scheduledAt:string;settledAt:string|null;
  outcome:"pending"|"won"|"lost"|"void"|"abstained";
  matchStatus:string|null;format:string|null;score:string|null;
  referenceOdds:number|null;referenceOddsSource:string|null;referenceOddsCapturedAt:string|null;
};
export type ReconcileRun={jobType:string;status:string;startedAt:string;finishedAt:string|null;
  settled:number|null;issues:string[]};
export type OpinionCoverage={eligible:number;withPick:number;withoutPick:number;pct:number|null;since:string|null};
export type OpinionDashboard={ready:boolean;stats:OpinionStats;rows:OpinionRow[];totalRows:number;page:number;
  byFormat:FormatSummary[];coverage:OpinionCoverage|null;isAdmin:boolean;
  lastReconciledAt:string|null;recentFailures:number;runs:ReconcileRun[]};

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

export const getPregameOpinionHistory=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((i:{period:typeof PERIODS[number];status:OpinionStatus;page:number})=>{
    if(!i||!PERIODS.includes(i.period)||!STATUSES.includes(i.status)||
      !Number.isInteger(i.page)||i.page<0||i.page>200)throw new Error("Filtros inválidos.");
    return i;
  })
  .handler(async({context,data}):Promise<OpinionDashboard>=>{
    const db=context.supabase as any;
    const since=data.period==="all"?null:new Date(Date.now()-
      (data.period==="7d"?7:data.period==="30d"?30:90)*86400_000).toISOString();
    const stats:OpinionStats={total:0,won:0,lost:0,pending:0,voids:0,abstained:0,winrate:null};
    const empty={byFormat:[],coverage:null,isAdmin:false,lastReconciledAt:null,recentFailures:0,runs:[]};
    let all=db.from("pregame_opinions").select("outcome,match_id,match:matches(format)");
    if(since)all=all.gte("scheduled_at",since);
    const {data:outcomes,error}=await all.limit(10000);
    if(error){
      if(["42P01","PGRST205"].includes(error.code??""))return {ready:false,stats,rows:[],totalRows:0,page:data.page,...empty};
      throw new Error("Não foi possível ler os palpites registrados.");
    }
    for(const r of outcomes??[]){
      stats.total++;
      if(r.outcome==="won")stats.won++;else if(r.outcome==="lost")stats.lost++;
      else if(r.outcome==="pending")stats.pending++;else if(r.outcome==="void")stats.voids++;
      else if(r.outcome==="abstained")stats.abstained++;
    }
    stats.winrate=stats.won+stats.lost?stats.won/(stats.won+stats.lost):null;
    const byFormat=summarizeByFormat((outcomes??[]).map((r:any)=>({outcome:r.outcome,format:r.match?.format??null}))).formats;
    // Coverage: finished fixtures since the ledger's first record (never the
    // 2085 historical games played before any pick existed).
    let coverage:OpinionCoverage|null=null;
    const {data:first}=await db.from("pregame_opinions").select("scheduled_at")
      .order("scheduled_at",{ascending:true}).limit(1);
    const ledgerStart:string|null=first?.[0]?.scheduled_at??null;
    if(ledgerStart){
      const start=since&&since>ledgerStart?since:ledgerStart;
      const {data:done}=await db.from("matches").select("id").eq("status","finished")
        .not("team1_id","is",null).not("team2_id","is",null)
        .gte("scheduled_at",start).lte("scheduled_at",new Date().toISOString()).limit(5000);
      const picked=(outcomes??[]).filter((r:any)=>r.outcome!=="abstained").map((r:any)=>r.match_id);
      coverage={...ledgerCoverage((done??[]).map((m:any)=>m.id),picked),since:start};
    }
    const {data:adminFlag}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
    const isAdmin=adminFlag===true;
    const recon=await reconcileStatus(isAdmin);
    let q=db.from("pregame_opinions").select("*",{count:"exact"});
    if(since)q=q.gte("scheduled_at",since);
    q=data.status==="all"?q.neq("outcome","abstained"):q.eq("outcome",data.status);
    const {data:rows,count,error:rowsError}=await q.order("scheduled_at",{ascending:false})
      .range(data.page*30,data.page*30+29);
    if(rowsError)throw new Error("Não foi possível ler os palpites registrados.");
    const teamIds=[...new Set<string>((rows??[]).flatMap((r:any)=>[r.team1_id,r.team2_id]))];
    const matchIds=[...new Set<string>((rows??[]).map((r:any)=>r.match_id))];
    const [teams,matches]=await Promise.all([
      teamIds.length?context.supabase.from("teams").select("id,name").in("id",teamIds):{data:[]},
      matchIds.length?context.supabase.from("matches").select("id,status,format,team1_score,team2_score").in("id",matchIds):{data:[]},
    ]);
    const name=new Map<string,string>((teams.data??[]).map((t:any)=>[t.id,t.name]));
    const match=new Map<string,any>((matches.data??[]).map((m:any)=>[m.id,m]));
    return {ready:true,stats,totalRows:count??0,page:data.page,byFormat,coverage,isAdmin,...recon,rows:(rows??[]).map((r:any)=>{
      const m=match.get(r.match_id);
      return {
        id:r.id,matchId:r.match_id,team1Name:name.get(r.team1_id)??"Equipe 1",team2Name:name.get(r.team2_id)??"Equipe 2",
        pickedTeamName:r.picked_team_id?name.get(r.picked_team_id)??null:null,
        kind:r.kind,basis:r.basis,evidenceLevel:Math.max(0,Math.min(3,Number(r.evidence_level)||0)) as EvidenceLevel,
        summary:r.summary,evidence:Array.isArray(r.evidence)?r.evidence.filter((x:unknown)=>typeof x==="string"):[],
        recordedAt:r.recorded_at,scheduledAt:r.scheduled_at,settledAt:r.settled_at,outcome:r.outcome,
        matchStatus:m?.status??null,format:m?.format??null,
        score:m&&m.status==="finished"&&Number.isInteger(m.team1_score)?m.team1_score+" : "+m.team2_score:null,
        referenceOdds:r.reference_odds===null?null:Number(r.reference_odds),
        referenceOddsSource:r.reference_odds_source,referenceOddsCapturedAt:r.reference_odds_captured_at,
      };
    })};
  });
