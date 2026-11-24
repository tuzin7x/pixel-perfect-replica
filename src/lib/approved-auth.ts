import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth as baseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Closed site (owner 2026-11-24): every server function needs a signed-in AND approved account. Pending or refused
 * accounts get "Conta aguardando aprovação" from the server, whatever the page tries to call. Approved answers are
 * kept 5 min in memory, pending ones 10 s (so an approval takes effect at once).
 */
const cache = new Map<string, { ok: boolean; at: number }>();
export const ACCOUNT_PENDING_ERROR = "Conta aguardando aprovação da dona do site.";

async function approved(userId: string): Promise<boolean> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < (hit.ok ? 300_000 : 10_000)) return hit.ok;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any).from("account_approvals").select("status").eq("user_id", userId).maybeSingle();
  // A read failure never locks out an account that was already approved here; it does not approve a new one either.
  if (error) return hit?.ok ?? false;
  const ok = data?.status === "approved";
  cache.set(userId, { ok, at: Date.now() });
  return ok;
}

export const requireSupabaseAuth = createMiddleware({ type: "function" })
  .middleware([baseAuth])
  .server(async ({ next, context }) => {
    if (!(await approved((context as { userId: string }).userId))) throw new Error(ACCOUNT_PENDING_ERROR);
    return next();
  });
