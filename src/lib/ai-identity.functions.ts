import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const faceitId=/^[a-zA-Z0-9-]{8,100}$/;
const steamId=/^\d{16,18}$/;
async function authorized(ctx:{supabase:any;userId:string}){
  const {data,error}=await ctx.supabase.rpc("has_role",{_user_id:ctx.userId,_role:"admin"});
  if(error||!data)throw new Error("Vínculos entre provedores exigem administração.");
}
/** FACEIT lifetime stats can only be used for fixtures after capture!
 * The admin independently verifies that both accounts belong to the SAME
 * professional organization, since identical nicknames prove nothing.
 */
export function faceitTeamFeature(stats:Array<{name:string;value:string}>):
  {value:number;sampleSize:number}|null{
  const byName=new Map(stats.map(s=>[s.name.toLowerCase().trim(),s.value]));
  const number=(keys:string[])=>{
    for(const key of keys){
      const raw=byName.get(key);
      if(!raw)continue;
      const parsed=Number(raw.replace(/[%\s,]/g,""));
      if(Number.isFinite(parsed))return parsed;
    }
    return null;
  };
  const games=number(["matches","matches played","games played"]);
  const win=number(["win rate %","win rate","winrate","win percentage"]);
  if(games===null||!Number.isInteger(games)||games<3||games>100_000||
    win===null||win<0||win>100)return null;
  return {value:win/100,sampleSize:games};
}
export const verifyFaceitTeamSnapshot=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((v:{teamId:string;faceitName:string;faceitId:string;confirmed:boolean})=>{
   if(!v||!uuid.test(v.teamId)||!faceitId.test(v.faceitId)||
     typeof v.faceitName!=="string"||v.faceitName.trim().length<2||
     v.faceitName.length>60||v.confirmed!==true)
     throw new Error("Escolha a equipe, confirme a identidade e informe o perfil FACEIT.");
   return {...v,faceitName:v.faceitName.trim()};
 })
 .handler(async({context,data})=>{
   await authorized(context);
   const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
   const db=supabaseAdmin as any;
   const {data:team,error:teamError}=await db.from("teams")
     .select("id,name").eq("id",data.teamId).maybeSingle();
   if(teamError||!team)throw new Error("Equipe profissional não encontrada.");
   const {researchFaceit}=await import("@/lib/providers/faceit.server");
   const profile=await researchFaceit("team",data.faceitName);
   if(!profile||profile.id!==data.faceitId)
     throw new Error("A identidade FACEIT não corresponde ao registro verificado.");
   const {data:old,error:oldError}=await db.from("ai_verified_identity_links")
     .select("id,entity_id").eq("source_id","faceit").eq("entity_type","team")
     .eq("external_id",profile.id).maybeSingle();
   if(oldError)throw new Error("Falha ao conferir vínculo existente.");
   if(old&&old.entity_id!==data.teamId)
     throw new Error("Esta identidade FACEIT já pertence a outra equipe. Revisão manual necessária.");
   let id=old?.id as string|undefined;
   if(!id){
     const {data:created,error:linkError}=await db.from("ai_verified_identity_links")
       .insert({source_id:"faceit",entity_type:"team",
         external_id:profile.id,entity_id:data.teamId,
         evidence_url:profile.sourceUrl,verified_by:context.userId})
       .select("id").single();
     if(linkError||!created)throw new Error("Não foi possível salvar vínculo FACEIT.");
     id=created.id;
   }
   const fact=faceitTeamFeature(profile.statistics);
   let observed=false;
   if(fact){
     const {error:featureError}=await db.from("ai_team_feature_observations").insert({
       source_id:"faceit",team_id:data.teamId,identity_link_id:id,
       source_event_id:profile.id+":"+profile.fetchedAt,
       metric:"win_rate",value:fact.value,sample_size:fact.sampleSize,
       observed_at:profile.fetchedAt,captured_by:context.userId,
     });
     if(featureError)throw new Error("Vínculo confirmado; falha ao salvar snapshot histórico.");
     observed=true;
   }
   return {linked:true,observed,teamName:String(team.name),
     note:observed?"Snapshot datado salvo; utilizável apenas em jogos futuros.":
       "Vínculo auditado; FACEIT não forneceu Win Rate e Matches suficientes neste perfil."};
 });
export const verifyAwpyPlayerIdentity=createServerFn({method:"POST"})
 .middleware([requireSupabaseAuth])
 .inputValidator((v:{steamId:string;playerId:string;confirmed:boolean})=>{
   if(!v||!steamId.test(v.steamId)||!uuid.test(v.playerId)||v.confirmed!==true)
     throw new Error("Confirme o SteamID da demo e o ID de jogador profissional.");
   return v;
 })
 .handler(async({context,data})=>{
   await authorized(context);
   const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
   const db=supabaseAdmin as any;
   const {data:player,error}=await db.from("players")
     .select("id,nickname").eq("id",data.playerId).maybeSingle();
   if(error||!player)throw new Error("Jogador do elenco profissional não encontrado.");
   const {data:existing,error:lookupError}=await db.from("ai_verified_identity_links")
     .select("entity_id").eq("source_id","awpy").eq("entity_type","player")
     .eq("external_id",data.steamId).maybeSingle();
   if(lookupError)throw new Error("Falha ao conferir vínculo Awpy.");
   if(existing){
     if(existing.entity_id!==data.playerId)throw new Error("SteamID já vinculado a outro jogador.");
     return {linked:true,nickname:String(player.nickname)};
   }
   const {error:writeError}=await db.from("ai_verified_identity_links")
     .insert({source_id:"awpy",entity_type:"player",external_id:data.steamId,
       entity_id:data.playerId,
       evidence_url:"https://steamcommunity.com/profiles/"+data.steamId,
       verified_by:context.userId});
   if(writeError)throw new Error("Falha ao salvar vínculo SteamID/Awpy.");
   return {linked:true,nickname:String(player.nickname)};
 });
