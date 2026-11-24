import { createFileRoute } from "@tanstack/react-router";

/** Stockholm executor (owner 2026-11-24): claim. Bearer LIVE_INGEST_TOKEN; see src/lib/exec-bridge.server.ts. */
export const Route = createFileRoute("/api/public/exec/claim")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authLiveIngest } = await import("@/lib/live-fills.server");
        const denied = await authLiveIngest(request);
        if (denied) return denied;
        const body = await request.json().catch(() => null);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const bridge = await import("@/lib/exec-bridge.server");
        try {
          const out = { status: "ok", claimed: !!(await bridge.execClaim(supabaseAdmin, String(body?.id ?? ""))) };
          return Response.json(out, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ status: "error", reason: e instanceof Error ? e.message.slice(0, 200) : "erro" }, { status: 400 });
        }
      },
    },
  },
});
