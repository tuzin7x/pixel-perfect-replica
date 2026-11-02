import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {validateAwpyDemoReport,type AwpyPlayer} from "./awpy-report";

export type SavedAwpyReport={
  id:string;match_id:string;map_name:string;round_count:number;kill_count:number;
  player_stats:AwpyPlayer[];parsed_at:string;imported_at:string;demo_sha256:string;
};
export type AwpyMatchLookup={ready:boolean;reports:SavedAwpyReport[]};

export const getAwpyMatchReports=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((i:{matchId:string})=>{
    if(!i||typeof i.matchId!=="string"||
      !/^[a-f0-9]{8}-[a-f0-9-]{27,36}$/i.test(i.matchId))
      throw new Error("ID de partida inválido.");
    return i;
  })
  .handler(async({context,data}):Promise<AwpyMatchLookup>=>{
    // Table 0005 is new; the generated Supabase types are still pre-migration.
    const db=context.supabase as any;
    const {data:rows,error}=await db.from("awpy_demo_reports")
      .select("id,match_id,map_name,round_count,kill_count,player_stats,parsed_at,imported_at,demo_sha256")
      .eq("match_id",data.matchId).order("imported_at",{ascending:false}).limit(10);
    if(error){
      if(["42P01","PGRST205"].includes(error.code??""))
        return {ready:false,reports:[]};
      throw new Error("Não foi possível carregar os relatórios Awpy.");
    }
    return {ready:true,reports:(rows??[]).map((row:any)=>({
      id:String(row.id),match_id:String(row.match_id),
      map_name:String(row.map_name),round_count:Number(row.round_count),
      kill_count:Number(row.kill_count),
      player_stats:(Array.isArray(row.player_stats)?row.player_stats:[]) as AwpyPlayer[],
      parsed_at:String(row.parsed_at),imported_at:String(row.imported_at),
      demo_sha256:String(row.demo_sha256),
    }))};
  });

/** The demo was processed OFFLINE by Awpy. Only a verified admin may attach
 * the sanitized analysis to a match already marked finished. No retroactive
 * machine-learning predictions or odds are generated. */
export const importAwpyDemoReport=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((value:unknown)=>validateAwpyDemoReport(value))
  .handler(async({context,data})=>{
    const {data:isAdmin,error:roleError}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(roleError||!isAdmin)throw new Error("Somente administradores podem importar demos.");
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as any;
    const {data:match,error:matchError}=await db.from("matches")
      .select("id,status,scheduled_at").eq("id",data.matchId).maybeSingle();
    if(matchError||!match||match.status!=="finished")
      throw new Error("Relatórios Awpy só podem ser associados a partidas concluídas e existentes.");
    if(match.scheduled_at&&Date.parse(data.extractedAt)<Date.parse(match.scheduled_at))
      throw new Error("Extração não pode ser anterior à partida correspondente.");
    const {data:existing,error:existingError}=await db.from("awpy_demo_reports")
      .select("id,match_id").eq("demo_sha256",data.demoSha256).maybeSingle();
    if(existingError)throw new Error("Falha ao verificar duplicidade de demo.");
    if(existing){
      if(existing.match_id!==data.matchId)
        throw new Error("A demo já está vinculada a uma partida diferente.");
      return {stored:false,duplicate:true};
    }
    const {error}=await db.from("awpy_demo_reports").insert({
      match_id:data.matchId,demo_sha256:data.demoSha256,
      map_name:data.mapName,round_count:data.rounds,kill_count:data.kills,
      player_stats:data.players,parsed_at:data.extractedAt,
      uploaded_by:context.userId,source:"awpy_local_demo",
    });
    if(error)throw new Error("Não foi possível salvar o relatório Awpy. Verifique a migração do banco.");
    return {stored:true,duplicate:false};
  });
