import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {BOT_MODES,type BotMode} from "./engine/bot-winrate";

const PERIODS=["7d","30d","90d","all"] as const;
export type ResearchPeriod=typeof PERIODS[number];
export type ResearchStats={
  mode:BotMode;total:number;won:number;lost:number;pending:number;
  abstained:number;accuracy:number|null;
};
export type ResearchHistoryRow={
  id:string;mode:BotMode;marketId:string;
  team1Name:string;team2Name:string;predictedTeamName:string|null;
  createdAt:string;scheduledAt:string;resolvedAt:string|null;
  index:number|null;outcome:"pending"|"won"|"lost"|"void"|"abstained";
  reason:string;evidence:string[];matchedResultId:string|null;
};
export type ResearchDashboard={
  ready:boolean;reason:string|null;period:ResearchPeriod;mode:BotMode;
  stats:Record<BotMode,ResearchStats>;history:ResearchHistoryRow[];
  page:number;totalRows:number;checkedAt:string;truncated:boolean;
};
export const getResearchSignalHistory=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((i:{mode:BotMode;period:ResearchPeriod;page:number;kind?:"selections"|"abstained"})=>{
    if(!i||!BOT_MODES.includes(i.mode)||!PERIODS.includes(i.period)||
      !Number.isInteger(i.page)||i.page<0||i.page>100||
      (i.kind!==undefined&&i.kind!=="selections"&&i.kind!=="abstained"))
      throw new Error("Filtros inválidos.");
    return {...i,kind:i.kind??"selections"};
  })
  .handler(async({context,data}):Promise<ResearchDashboard>=>{
    const now=Date.now();
    const empty=(mode:BotMode):ResearchStats=>({
      mode,total:0,won:0,lost:0,pending:0,abstained:0,accuracy:null});
    const stats={ai:empty("ai"),sniper:empty("sniper"),analyst:empty("analyst"),
      underdog:empty("underdog")};
    const response:ResearchDashboard={
      ready:false,reason:null,period:data.period,mode:data.mode,
      stats,history:[],page:data.page,totalRows:0,truncated:false,
      checkedAt:new Date(now).toISOString()};
    const since=data.period==="all"?null:new Date(now-
      (data.period==="7d"?7:data.period==="30d"?30:90)*86400_000).toISOString();
    const db=context.supabase as any;
    let summary=db.from("bot_catalog_signals").select("mode,outcome")
      .order("recorded_at",{ascending:false});
    if(since)summary=summary.gte("recorded_at",since);
    // Bounded page scan to avoid silently declaring sampled statistics complete.
    let scanned=0;
    for(let page=0;page<8;page++){
      const {data,error}=await summary.range(page*1000,(page+1)*1000-1);
      if(error){
        if(["42P01","PGRST205"].includes(error.code??""))
          return {...response,reason:"Migração dos sinais históricos ainda não aplicada."};
        throw new Error("Não foi possível ler as opiniões dos bots.");
      }
      for(const row of data??[]){
        const mode=row.mode as BotMode;
        if(!BOT_MODES.includes(mode))continue;
        const stat=stats[mode];
        stat.total++;
        if(row.outcome==="won")stat.won++;
        else if(row.outcome==="lost")stat.lost++;
        else if(row.outcome==="pending")stat.pending++;
        else if(row.outcome==="abstained")stat.abstained++;
      }
      scanned+=(data??[]).length;
      if((data??[]).length<1000)break;
    }
    for(const mode of BOT_MODES){
      const stat=stats[mode];stat.accuracy=stat.won+stat.lost?
        stat.won/(stat.won+stat.lost):null;
    }
    let query=db.from("bot_catalog_signals")
      .select("id,mode,market_id,team1_name,team2_name,picked_team_id,team1_id,team2_id,recorded_at,scheduled_at,settled_at,form_index,outcome,reason,evidence,matched_result_id",{count:"exact"})
      .eq("mode",data.mode);
    // Abstentions live in their own collapsed list, never in the main one.
    query=data.kind==="abstained"?query.eq("outcome","abstained"):query.neq("outcome","abstained");
    if(since)query=query.gte("recorded_at",since);
    const {data:rows,count,error:rowsError}=await query
      .order("recorded_at",{ascending:false})
      .range(data.page*30,(data.page+1)*30-1);
    if(rowsError)throw new Error("Não foi possível consultar o histórico dos sinais.");
    const history:ResearchHistoryRow[]=(rows??[]).map((r:any)=>({
      id:r.id,mode:r.mode,marketId:r.market_id,
      team1Name:r.team1_name,team2Name:r.team2_name,
      predictedTeamName:r.picked_team_id===r.team1_id?r.team1_name:
        r.picked_team_id===r.team2_id?r.team2_name:null,
      createdAt:r.recorded_at,scheduledAt:r.scheduled_at,
      resolvedAt:r.settled_at??null,index:r.form_index===null?null:Number(r.form_index),
      outcome:r.outcome,reason:r.reason,
      evidence:Array.isArray(r.evidence)?
        r.evidence.filter((x:unknown)=>typeof x==="string").slice(0,12):[],
      matchedResultId:r.matched_result_id??null,
    }));
    return {...response,ready:true,stats,history,
      truncated:scanned>=8000,totalRows:count??0};
  });
