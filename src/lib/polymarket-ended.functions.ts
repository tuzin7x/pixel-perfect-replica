import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { PolymarketEnded } from "@/lib/polymarket-ended.server";

/** Live fixtures already ended on Polymarket or stuck "live" (display only, R52); see polymarket-ended.server. */
export const getPolymarketEnded = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<PolymarketEnded> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readPolymarketEnded } = await import("@/lib/polymarket-ended.server");
    return readPolymarketEnded(supabaseAdmin);
  });
