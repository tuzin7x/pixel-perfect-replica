import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import type {FaceitResearchKind} from "./providers/faceit";

/** Admin-only: limits quota usage and protects the server API key. */
export const getFaceitResearch=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((x:{kind:FaceitResearchKind;query:string})=>{
    if(!x||(x.kind!=="player"&&x.kind!=="team")||
      typeof x.query!=="string"||x.query.trim().length<2||
      x.query.length>60||!/^[-\p{L}\p{N}_. ]+$/u.test(x.query))
      throw new Error("Informe o nickname exato do jogador ou equipe FACEIT.");
    return {kind:x.kind,query:x.query.trim()};
  })
  .handler(async({context,data})=>{
    const {data:admin,error}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(error||!admin)throw new Error("Acesso restrito a administradores.");
    const {researchFaceit}=await import("./providers/faceit.server");
    return {result:await researchFaceit(data.kind,data.query),
      checkedAt:new Date().toISOString()};
  });
