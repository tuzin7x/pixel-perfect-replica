import {createFileRoute} from "@tanstack/react-router";

/** Admin-only research probe of the OddsPapi API (fixed path shapes, GET only, nothing stored;
 * `oddspapiProbe`). 404 "sem chave" until the owner adds ODDSPAPI_API_KEY. Each call spends
 * one of the 250 monthly requests of the free plan. */
export const Route=createFileRoute("/api/admin/oddspapi-probe")({
  server:{handlers:{GET:async({request})=>{
    const token=/^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization")??"")?.[1];
    if(!token)return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {data:user,error}=await db.auth.getUser(token);
    if(error||!user?.user)return Response.json({error:"Não autorizado."},{status:401});
    const {data:isAdmin}=await (db as any).rpc("has_role",{_user_id:user.user.id,_role:"admin"});
    if(!isAdmin)return Response.json({error:"Somente administradores."},{status:403});
    const {hasOddspapiKey,oddspapiProbe,oddspapiProbePathAllowed}=await import("@/lib/providers/oddspapi.server");
    const path=new URL(request.url).searchParams.get("path")??"";
    if(path==="")return Response.json({configured:hasOddspapiKey()},{status:200,headers:{"cache-control":"no-store"}});
    if(!hasOddspapiKey())return Response.json({error:"sem chave",configured:false},{status:404});
    if(!oddspapiProbePathAllowed(path))return Response.json({error:"Caminho não permitido."},{status:400});
    try{
      const r=await oddspapiProbe(path);
      return new Response(r.body,{status:r.status===200?200:502,headers:{"content-type":"application/json","cache-control":"no-store","x-upstream-status":String(r.status)}});
    }catch(e){
      return Response.json({error:e instanceof Error?e.message.slice(0,200):"falha"},{status:502});
    }
  }}},
});
