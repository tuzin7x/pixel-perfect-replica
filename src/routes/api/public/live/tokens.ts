import { createFileRoute } from "@tanstack/react-router";

/** Real-time collector: which Polymarket tokens to watch (linked CS2 markets). Bearer LIVE_INGEST_TOKEN. */
export const Route = createFileRoute("/api/public/live/tokens")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { authLiveIngest, liveTokenMapCached } = await import("@/lib/live-fills.server");
        const denied = await authLiveIngest(request);
        if (denied) return denied;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const tokens = await liveTokenMapCached(supabaseAdmin);
        const { noteCollectorHeartbeat } = await import("@/lib/live-fills.server");
        await noteCollectorHeartbeat(supabaseAdmin, tokens.length).catch(() => null);
        return Response.json({ status: "ok", tokens: tokens.map((t) => t.tokenId), at: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
      },
    },
  },
});
