import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";
import { normalizePagePath } from "@/lib/page-views";

/** One row per page opened (append-only `page_views`, migration 0203). A failure never reaches the viewer. */
export const recordPageView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { path?: string }) => ({ path: normalizePagePath(String(i?.path ?? "")) }))
  .handler(async ({ data, context }) => {
    if (!data.path) return { ok: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("page_views").insert({ user_id: context.userId, path: data.path });
    return { ok: !error };
  });
