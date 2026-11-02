import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Access is limited to signed-in users by requireSupabaseAuth.
 // No client ever sees the provider key; all calls remain on the backend.
export const getCitoStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { hasCitoKey, citoQuota } = await import("@/lib/cito.server");
    const configured=hasCitoKey();
    if (!configured) return { configured, privateMode: true, autoPolling: true,
      remaining: null as number|null, limit: null as number|null,
      automaticAllowed: false, quotaError: null as string|null };
    try {
      const quota=await citoQuota();
      return { configured, privateMode: true, autoPolling: true, remaining:quota.remaining,
        limit:quota.limit,automaticAllowed:quota.automaticAllowed,quotaError:null as string|null };
    } catch (err) {
      return {configured,privateMode:true,autoPolling:true,
        remaining:null as number|null,limit:null as number|null,automaticAllowed:false,
        quotaError:err instanceof Error?err.message:"Falha ao verificar cota."};
    }
  });

export const fetchCitoLive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {automatic?: boolean}) => ({
    automatic:input?.automatic===true,
  }))
  .handler(async ({ data }) => {
    const { citoLiveList } = await import("@/lib/cito.server");
    return citoLiveList(data.automatic);
  });

export const fetchCitoDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { matchId: string; kind: "overview" | "state" | "scoreboard" | "player-stats" | "veto"; automatic?: boolean }) => {
    const matchId = typeof input?.matchId === "string" ? input.matchId : "";
    const kind = input?.kind;
    if (!/^cs2-match-\d{1,16}$/.test(matchId) ||
      !["overview","state","scoreboard","player-stats","veto"].includes(kind)) {
      throw new Error("Selecione uma partida e um tipo de dado válidos.");
    }
    return { matchId, kind, automatic: input?.automatic===true };
  })
  .handler(async ({ data }) => {
    const { citoMatchDetail } = await import("@/lib/cito.server");
    return citoMatchDetail(data.matchId,data.kind,data.automatic);
  });


/** Portraits are requested only for the two teams in a confirmed live scoreboard.
 * Cito's quota guard and cache remain on the backend; API key never goes to the browser.
 */
export const fetchCitoTeamPortraits = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:{teamIds:[string,string]})=>{
    const ids=input?.teamIds;
    if (!Array.isArray(ids) || ids.length!==2 ||
        ids.some(id=>typeof id!=="string" || !/^cs2-team-\d{1,16}$/.test(id)) ||
        ids[0]===ids[1]) throw new Error("Selecione duas equipes válidas.");
    return {teamIds:ids as [string,string]};
  })
  .handler(async ({data})=>{
    const {citoTeamPortraits}=await import("@/lib/cito.server");
    return citoTeamPortraits(data.teamIds,true);
  });
