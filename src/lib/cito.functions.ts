import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertPrivateTester(context: {
  supabase: { rpc: (name: string, args: Record<string,unknown>) => any };
  userId: string;
}) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId, _role: "admin",
  });
  if (error || !data) throw new Error("CitoAPI está restrita a testes privados do administrador.");
}

export const getCitoStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPrivateTester(context);
    const { hasCitoKey } = await import("@/lib/cito.server");
    return { configured: hasCitoKey(), privateMode: true, autoPolling: false };
  });

export const fetchCitoLive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPrivateTester(context);
    const { citoLiveList } = await import("@/lib/cito.server");
    return citoLiveList();
  });

export const fetchCitoDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { matchId: string; kind: "state" | "scoreboard" | "player-stats" | "veto" }) => {
    const matchId = typeof input?.matchId === "string" ? input.matchId : "";
    const kind = input?.kind;
    if (!/^cs2-match-\d{1,16}$/.test(matchId) ||
      !["state","scoreboard","player-stats","veto"].includes(kind)) {
      throw new Error("Selecione uma partida e um tipo de dado válidos.");
    }
    return { matchId, kind };
  })
  .handler(async ({ data, context }) => {
    await assertPrivateTester(context);
    const { citoMatchDetail } = await import("@/lib/cito.server");
    return citoMatchDetail(data.matchId,data.kind);
  });
