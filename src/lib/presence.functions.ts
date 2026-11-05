import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Heartbeat: stamps the caller's last_seen_at with the server clock. */
export const pingPresence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("user_presence")
      .upsert({ user_id: context.userId, last_seen_at: new Date().toISOString() });
    return { ok: !error };
  });
