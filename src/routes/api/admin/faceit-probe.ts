import {createFileRoute} from "@tanstack/react-router";

/** Admin-only research probe of the official FACEIT Data API (fixed path shapes, GET only,
 * nothing stored; `faceitProbe`). The caller's Supabase token is verified and must belong
 * to an admin (`has_role`). */
export const Route=createFileRoute("/api/admin/faceit-probe")({
  server:{handlers:{GET:async({request})=>{
    const token=/^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization")??"")?.[1];
    if(!token)return Response.json({error:"Não autorizado."},{status:401});
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const {data:user,error}=await db.auth.getUser(token);
    if(error||!user?.user)return Response.json({error:"Não autorizado."},{status:401});
    const {data:isAdmin}=await (db as any).rpc("has_role",{_user_id:user.user.id,_role:"admin"});
    if(!isAdmin)return Response.json({error:"Somente administradores."},{status:403});
    const path=new URL(request.url).searchParams.get("path")??"";
    const {faceitProbe,faceitProbePathAllowed}=await import("@/lib/providers/faceit.server");
    if(!faceitProbePathAllowed(path))return Response.json({error:"Caminho não permitido."},{status:400});
    try{
      const body=JSON.stringify(await faceitProbe(path));
      return new Response(body.length>400_000?JSON.stringify({truncated:true,head:body.slice(0,400_000)}):body,
        {status:200,headers:{"content-type":"application/json","cache-control":"no-store"}});
    }catch(e){
      return Response.json({error:e instanceof Error?e.message.slice(0,200):"falha"},{status:502});
    }
  }}},
});
