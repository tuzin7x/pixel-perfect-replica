import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadProspectiveElo, type EloProspectiveResult } from "@/lib/elo-prospective.server";

export type EloProspectiveAccess = { access: "restricted" } | ({ access: "admin" } & EloProspectiveResult);

/** Only admins can read full prediction ledger and validation progress.
 * Public users get the derived, evidence-gated verdict, never raw training data.
 */
export const getEloProspectiveScoreboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EloProspectiveAccess> => {
    const { data: admin, error } = await context.supabase.rpc("has_role", {
      _user_id: context.userId, _role: "admin",
    });
    if (error || !admin) return { access: "restricted" };
    return { access: "admin", ...(await loadProspectiveElo(context.supabase)) };
  });
