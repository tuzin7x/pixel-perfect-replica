import { createFileRoute } from "@tanstack/react-router";

/** Stockholm executor (owner 2026-11-24): long-poll for the next manual order. Bearer LIVE_INGEST_TOKEN; see
 * src/lib/exec-bridge.server.ts `execWait`. */
export const Route = createFileRoute("/api/public/exec/wait")({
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
          const out = { status: "ok", ...(await bridge.execWait(supabaseAdmin, body)) };
          return Response.json(out, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ status: "error", reason: e instanceof Error ? e.message.slice(0, 200) : "erro" }, { status: 400 });
        }
      },
    },
  },
});
