import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertPrivateTester(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId, _role: "admin",
  });
  if (error || !data) throw new Error("CitoAPI está restrita a testes privados do administrador.");
}

export const getCitoStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPrivateTester(context);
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
  .handler(async ({ context,data }) => {
    await assertPrivateTester(context);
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
  .handler(async ({ data, context }) => {
    await assertPrivateTester(context);
    const { citoMatchDetail } = await import("@/lib/cito.server");
    return citoMatchDetail(data.matchId,data.kind,data.automatic);
  });
