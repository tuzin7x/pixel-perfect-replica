import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {shadowScoreboard,SHADOW_CHAMPION,SHADOW_CHALLENGER,SHADOW_V6,SHADOW_V7,SHADOW_CHALLENGERS,SHADOW_MIN_N,type ShadowScoreboard} from "@/lib/engine/shadow-forecast";

import {marketBenchmark,MARKET_MIN_EDGE,MARKET_MIN_N,type ModelVsMarket} from "@/lib/engine/market-benchmark";

export type ShadowChallengerBoard={label:string;version:string;board:ShadowScoreboard};

export type ShadowScoreboardResult=
  |{access:"restricted"}
  |{access:"admin";board:ShadowScoreboard;champion:string;challenger:string;minN:number;truncated:boolean;
    /** One board per challenger, each paired only with its own version. */
    boards:ShadowChallengerBoard[];
    /** Recorded forecasts vs the pre-kickoff Polymarket quote; null = table unavailable. */
    market:{models:ModelVsMarket[];snapshots:number;minEdge:number;minN:number}|null};

/** Admin-only read of the prospective shadow ledger (RLS also restricts it).
 * Aggregates are derived on read; nothing is written. */
export const getShadowScoreboard=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<ShadowScoreboardResult>=>{
    const {data:isAdmin,error:roleError}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});
    if(roleError||!isAdmin)return {access:"restricted"};
    const rows:any[]=[];
    let truncated=false;
    for(let from=0;;from+=1000){
      const {data,error}=await context.supabase.from("shadow_forecasts")
        .select("id,match_id,model_version,model_role,team1_id,team2_id,format,scheduled_at,created_at,team1_prob,outcome,team1_won,settle_reason")
        .order("created_at",{ascending:true}).order("id",{ascending:true}).range(from,from+999);
      if(error)throw new Error("Não foi possível ler o registro prospectivo.");
      rows.push(...(data??[]));
      if(!data||data.length<1000)break;
      if(from>=19_000){truncated=true;break;}
    }
    // Evaluation-only market benchmark. Read after the fact; never a model input.
    let market:{models:ModelVsMarket[];snapshots:number;minEdge:number;minN:number}|null=null;
    const snaps:any[]=[];
    let snapError=false;
    for(let from=0;from<20_000;from+=1000){
      const {data,error}=await (context.supabase as any).from("market_kickoff_snapshots")
        .select("match_id,team1_id,team2_id,format,scheduled_at,observed_at,team1_ask,team1_bid,team2_ask,team2_bid,tradeable")
        .order("scheduled_at",{ascending:true}).order("id",{ascending:true}).range(from,from+999);
      if(error){snapError=true;break;}
      snaps.push(...(data??[]));
      if(!data||data.length<1000)break;
    }
    if(!snapError)market={models:marketBenchmark(rows,snaps,[SHADOW_CHAMPION,...SHADOW_CHALLENGERS]),
      snapshots:snaps.length,minEdge:MARKET_MIN_EDGE,minN:MARKET_MIN_N};
    const boards:ShadowChallengerBoard[]=[
      {label:"V5",version:SHADOW_CHALLENGER,board:shadowScoreboard(rows,SHADOW_CHALLENGER,"V5")},
      {label:"V6",version:SHADOW_V6,board:shadowScoreboard(rows,SHADOW_V6,"V6")},
      {label:"V7",version:SHADOW_V7,board:shadowScoreboard(rows,SHADOW_V7,"V7")},
    ];
    return {access:"admin",board:boards[0]!.board,champion:SHADOW_CHAMPION,challenger:SHADOW_CHALLENGER,minN:SHADOW_MIN_N,truncated,boards,market};
  });
