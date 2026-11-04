import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
type Kind="team"|"player";
const idPattern=/^[a-f0-9]{8}-[a-f0-9-]{27,36}$/i;
async function assertAdmin(context:{supabase:any;userId:string}){
  const {data,error}=await context.supabase.rpc("has_role",
    {_user_id:context.userId,_role:"admin"});
  if(error||!data)throw new Error("Somente administradores podem vincular identidades.");
}
export const findCanonicalFaceitTargets=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((x:{kind:Kind;query:string})=>{
    if(!x||(x.kind!=="team"&&x.kind!=="player")||
      typeof x.query!=="string"||x.query.trim().length<2||x.query.length>60||
      !/^[\p{L}\p{N} ._-]+$/u.test(x.query))
      throw new Error("Informe nome, nickname ou ID PandaScore válido.");
    return {kind:x.kind,query:x.query.trim()};
  }).handler(async({context,data})=>{
    await assertAdmin(context);
    const table=data.kind==="team"?"teams":"players";
    const field=data.kind==="team"?"name":"nickname";
    const query=data.query.replace(/[%_\\]/g,"");
    const db=context.supabase as any;
    const base=db.from(table).select(data.kind==="team"?
      "id,name":"id,nickname,real_name");
    const expression=data.kind==="player"?
      "nickname.ilike.%"+query+"%,real_name.ilike.%"+query+"%":null;
    const local=expression?base.or(expression):base.ilike(field,"%"+query+"%");
    const {data:rows,error}=await local.order(field,{ascending:true}).limit(30);
    if(error)throw new Error("Falha ao procurar identidade no histórico oficial.");
    let pandaCandidates:Awaited<ReturnType<
      typeof import("./pandascore-player-lookup.server").searchOfficialPandaPlayers>>=[];
    let providerError:string|null=null;
    if(data.kind==="player"){
      try{
        const {searchOfficialPandaPlayers,getOfficialPandaPlayer}=
          await import("./pandascore-player-lookup.server");
        pandaCandidates=/^\d{1,18}$/.test(data.query)
          ?[await getOfficialPandaPlayer(data.query)]
          :await searchOfficialPandaPlayers(data.query);
      }catch(e){
        providerError=e instanceof Error?e.message:"Consulta PandaScore indisponível.";
      }
    }
    return {targets:(rows??[]).map((x:any)=>({
      id:String(x.id),name:String(x[field]),
      realName:data.kind==="player"?x.real_name??null:null,
    })),pandaCandidates,providerError};
  });

/** Import a selected official PandaScore CS player, never a guessed FACEIT alias.
 * This creates a canonical PandaScore player, NOT a FACEIT identity link.
 * An admin must independently verify the profile before linking.
 */
export const importOfficialPandaPlayer=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((x:{externalId:string})=>{
    if(!x||typeof x.externalId!=="string"||
      !/^\d{1,18}$/.test(x.externalId))
      throw new Error("ID de jogador PandaScore inválido.");
    return x;
  }).handler(async({context,data})=>{
    await assertAdmin(context);
    const {getOfficialPandaPlayer}=await import("./pandascore-player-lookup.server");
    const player=await getOfficialPandaPlayer(data.externalId);
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {data:known,error:knownError}=await db.from("external_ids")
      .select("entity_id").eq("source_id","pandascore")
      .eq("entity_type","player").eq("external_id",data.externalId)
      .maybeSingle();
    if(knownError)throw new Error("Falha ao conferir identidade PandaScore.");
    if(known){
      return {id:String(known.entity_id),name:player.nickname,already:true};
    }
    const {data:stored,error:playerError}=await db.from("players")
      .upsert({
        slug:"pandascore-player-"+player.externalId,
        nickname:player.nickname,real_name:player.realName,
        country:player.country,source_id:"pandascore",
        source_url:player.sourceUrl,fetched_at:new Date().toISOString(),
      },{onConflict:"slug"}).select("id").single();
    if(playerError||!stored)
      throw new Error("Falha ao importar jogador PandaScore.");
    const {error:linkError}=await db.from("external_ids").upsert({
      source_id:"pandascore",entity_type:"player",
      entity_id:stored.id,external_id:player.externalId,
    },{onConflict:"source_id,entity_type,external_id"});
    if(linkError)
      throw new Error("Falha ao vincular o ID PandaScore ao jogador importado.");
    return {id:String(stored.id),name:player.nickname,already:false};
  });

export const linkFaceitToCanonical=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((x:{kind:Kind;entityId:string;faceitId:string})=>{
    if(!x||(x.kind!=="team"&&x.kind!=="player")||
      typeof x.entityId!=="string"||!idPattern.test(x.entityId)||
      typeof x.faceitId!=="string"||!/^[a-zA-Z0-9-]{8,100}$/.test(x.faceitId))
      throw new Error("IDs inválidos para vincular FACEIT.");
    return x;
  }).handler(async({context,data})=>{
    await assertAdmin(context);
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {researchFaceitById}=await import("@/lib/providers/faceit.server");
    const identity=await researchFaceitById(data.kind,data.faceitId);
    if(!identity)throw new Error("Identidade FACEIT não confirmada pela API.");
    const table=data.kind==="team"?"teams":"players";
    const localColumn=data.kind==="team"?"name":"nickname";
    const {data:entity,error:entityError}=await db.from(table)
      .select("id,"+localColumn).eq("id",data.entityId).maybeSingle();
    if(entityError||!entity)throw new Error("Equipe/jogador interno não localizado.");
    const {data:linked,error:lookupError}=await db.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id","faceit").eq("entity_type",data.kind)
      .or("entity_id.eq."+data.entityId+",external_id.eq."+data.faceitId).limit(20);
    if(lookupError)throw new Error("Falha ao verificar possíveis vínculos conflitantes.");
    if(linked?.some((r:any)=>r.external_id!==data.faceitId||r.entity_id!==data.entityId))
      throw new Error("A identidade FACEIT ou o registro interno já está vinculado a outra entidade.");
    const already=Boolean(linked?.some((r:any)=>
      r.external_id===data.faceitId&&r.entity_id===data.entityId));
    // Single DB transaction commits the cross-provider link AND its
    // immutable review. A failed audit can no longer leave a half-link.
    const {data:committed,error:commitError}=await (db as any).rpc(
      "link_verified_faceit_identity",{
        p_kind:data.kind,
        p_entity_id:data.entityId,
        p_faceit_id:data.faceitId,
        p_canonical_name:String((entity as any)[localColumn]),
        p_faceit_name:identity.name,
        p_source_url:identity.sourceUrl,
        p_verified_by:context.userId,
      });
    if(commitError||committed!==true)
      throw new Error("Vínculo FACEIT não confirmado; nenhuma alteração parcial deve ser aceita.");
    return {linked:true,already,
      canonicalName:String((entity as any)[localColumn]),
      faceitName:identity.name};
  });

/** A nickname/country match is a suggestion, NOT a training link.
 * All candidates are read only by admins, and actual links are recorded with
 * linkFaceitToCanonical's existing auditable transactional RPC.
 */
export const getFaceitReviewQueue=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth]).handler(async({context})=>{
    await assertAdmin(context);
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {data:candidates,error}=await (db as any)
      .from("faceit_player_candidates")
      .select("id,player_id,faceit_player_id,pandascore_nickname,pandascore_url,faceit_nickname,pandascore_country,faceit_country,faceit_url,reason,discovered_at")
      .eq("status","pending").order("discovered_at",{ascending:false}).limit(75);
    if(error)throw new Error("Falha ao consultar candidatos de vínculo FACEIT.");
    const ids=[...new Set((candidates??[]).map((x:any)=>x.player_id))];
    const {data:linked,error:linkError}=ids.length?
      await (db as any).from("external_ids").select("entity_id")
        .eq("source_id","faceit").eq("entity_type","player")
        .in("entity_id",ids):
      {data:[],error:null};
    if(linkError)throw new Error("Falha ao verificar candidatos já confirmados.");
    const approved=new Set((linked??[]).map((x:any)=>x.entity_id));
    return {candidates:(candidates??[]).filter((x:any)=>!approved.has(x.player_id))
      .map((x:any)=>({
        id:String(x.id),playerId:String(x.player_id),
        faceitId:String(x.faceit_player_id),
        playerName:String(x.pandascore_nickname),
        playerUrl:String(x.pandascore_url),
        faceitName:String(x.faceit_nickname),
        playerCountry:x.pandascore_country as string|null,
        faceitCountry:x.faceit_country as string|null,
        faceitUrl:String(x.faceit_url),
        reason:x.reason as string,discoveredAt:String(x.discovered_at),
      }))};
  });

export const rejectFaceitCandidate=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((x:{candidateId:string})=>{
    if(!x||typeof x.candidateId!=="string"||!idPattern.test(x.candidateId))
      throw new Error("Identificador de candidato inválido.");
    return x;
  }).handler(async({context,data})=>{
    await assertAdmin(context);
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {data:changed,error}=await (db as any)
      .from("faceit_player_candidates")
      .update({status:"rejected",reviewed_at:new Date().toISOString(),
        reviewed_by:context.userId})
      .eq("id",data.candidateId).eq("status","pending")
      .select("id").maybeSingle();
    if(error||!changed)throw new Error("Candidato ausente ou já revisado.");
    return {rejected:true};
  });
