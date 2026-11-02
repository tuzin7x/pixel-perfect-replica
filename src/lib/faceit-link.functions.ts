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
  .inputValidator((x:{kind:Kind;query:string})=>{
    if(!x||(x.kind!=="team"&&x.kind!=="player")||
      typeof x.query!=="string"||x.query.trim().length<2||x.query.length>60||
      !/^[\p{L}\p{N} ._-]+$/u.test(x.query))
      throw new Error("Informe um nome de equipe/jogador válido.");
    return {kind:x.kind,query:x.query.trim()};
  }).handler(async({context,data})=>{
    await assertAdmin(context);
    const table=data.kind==="team"?"teams":"players";
    const field=data.kind==="team"?"name":"nickname";
    const query=data.query.replace(/[%_\\]/g,"");
    const db=context.supabase as any;
    const {data:rows,error}=await db.from(table).select("id,"+field)
      .ilike(field,"%"+query+"%").order(field,{ascending:true}).limit(30);
    if(error)throw new Error("Falha ao procurar identidade no histórico oficial.");
    return {targets:(rows??[]).map((x:any)=>({
      id:String(x.id),name:String(x[field]),
    }))};
  });

export const linkFaceitToCanonical=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:{kind:Kind;entityId:string;faceitId:string})=>{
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
    if(error)throw new Error("Não foi possível gravar o vínculo exclusivo FACEIT.");
    const {error:reviewError}=await (db as any).from("faceit_identity_reviews").insert({
      kind:data.kind,entity_id:data.entityId,faceit_id:data.faceitId,
      canonical_name:String((entity as any)[localColumn]),
      faceit_name:identity.name,verified_by:context.userId,
      source_url:identity.sourceUrl,
    });
    if(reviewError)throw new Error("Vínculo salvo, mas falhou auditoria de identidade; confira o banco.");
    return {linked:true,already:false,canonicalName:String((entity as any)[localColumn]),
      faceitName:identity.name};
  });
