import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Db=SupabaseClient<Database>;
type Row=Pick<Database["public"]["Tables"]["predictions"]["Row"],
  "match_id"|"created_at"|"model_version_id"|"team1_win_prob"|"is_pre_match"|"data_quality">;

/** The public read only retrieves registered model data for requested fixtures.
 * A single global limit(100) used to silently hide model coverage on busy days.
 * The database remains the source of truth, no predictions are generated here.
 */
export async function loadPregameModelRows(db:Db,fixtureIds:readonly string[]):Promise<Row[]> {
  const result:Row[]=[];
  const modelFields="match_id,created_at,model_version_id,team1_win_prob,is_pre_match,data_quality";
  const ids=[...new Set(fixtureIds)];
  for(let i=0;i<ids.length;i+=40){
    for(let from=0;from<5000;from+=500){
      const {data,error}=await db.from("predictions")
        .select(modelFields)
        .in("match_id",ids.slice(i,i+40))
        .eq("is_pre_match",true)
        .order("created_at",{ascending:false})
        .order("match_id",{ascending:true})
        .range(from,from+499);
      if(error)throw new Error("Falha ao consultar os palpites registrados.");
      result.push(...(data??[]));
      if(!data||data.length<500)break;
      if(from===4500)throw new Error("Histórico de modelos maior que o limite auditável.");
    }
  }
  return result;
}
