import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {shadowScoreboard,SHADOW_CHAMPION,SHADOW_CHALLENGER,SHADOW_MIN_N,type ShadowScoreboard} from "@/lib/engine/shadow-forecast";

export type ShadowScoreboardResult=
  |{access:"restricted"}
  |{access:"admin";board:ShadowScoreboard;champion:string;challenger:string;minN:number;truncated:boolean};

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
    return {access:"admin",board:shadowScoreboard(rows),champion:SHADOW_CHAMPION,challenger:SHADOW_CHALLENGER,minN:SHADOW_MIN_N,truncated};
  });
