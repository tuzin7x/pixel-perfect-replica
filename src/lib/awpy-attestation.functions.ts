import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {validateAwpySides} from "./engine/awpy-attribution";

export const confirmAwpyTeamAttribution=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((v:{
    demoSha256:string;team1SteamIds:string[];team2SteamIds:string[];
    confirmed:boolean;
  })=>{
    if(!v||typeof v.demoSha256!=="string"||
      !/^[0-9a-f]{64}$/i.test(v.demoSha256)||v.confirmed!==true||
      !Array.isArray(v.team1SteamIds)||!Array.isArray(v.team2SteamIds))
      throw new Error("Confirme manualmente a identidade das duas equipes na demo.");
    return v;
  })
  .handler(async({context,data})=>{
    const {data:admin,error:roleError}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(roleError||!admin)throw new Error("Apenas administradores podem atestar demos.");
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as any;
    const {data:report,error:reportError}=await db.from("awpy_demo_reports")
      .select("id,match_id,player_stats")
      .eq("demo_sha256",data.demoSha256.toLowerCase()).maybeSingle();
    if(reportError||!report)throw new Error("Relatório Awpy ainda não foi importado.");
    const {data:match,error:matchError}=await db.from("matches")
      .select("id,status,team1_id,team2_id,scheduled_at")
      .eq("id",report.match_id).maybeSingle();
    if(matchError||!match||match.status!=="finished"||!match.team1_id||
      !match.team2_id||match.team1_id===match.team2_id)
      throw new Error("Partida oficial concluída não possui ambas as equipes.");
    const evidence=validateAwpySides(report.player_stats,
      data.team1SteamIds,data.team2SteamIds);
    const {data:old,error:oldError}=await db.from("awpy_team_attestations")
      .select("id").eq("report_id",report.id).maybeSingle();
    if(oldError)throw new Error("Falha ao verificar atribuição anterior.");
    if(old)throw new Error("A demo já tem uma atribuição de equipes imutável.");
    const {error}=await db.from("awpy_team_attestations").insert({
      report_id:report.id,match_id:match.id,
      team1_id:match.team1_id,team2_id:match.team2_id,
      team1_steam_ids:evidence.team1SteamIds,
      team2_steam_ids:evidence.team2SteamIds,
      team1_adr:evidence.adr1,team2_adr:evidence.adr2,
      team1_kast:evidence.kast1,team2_kast:evidence.kast2,
      attested_by:context.userId,
    });
    if(error)throw new Error("Não foi possível registrar atribuição Awpy.");
    return {confirmed:true,matchId:match.id,
      assignedPlayers:evidence.team1SteamIds.length+evidence.team2SteamIds.length};
  });
