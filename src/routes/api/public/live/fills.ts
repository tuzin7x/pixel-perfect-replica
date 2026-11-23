import { createFileRoute } from "@tanstack/react-router";

/**
 * Real-time collector: raw Polygon OrderFilled logs. The server decodes and filters them itself, stores live_fills
 * and, in the background, records suspicious-wallet entries/exits of the touched fixtures. Bearer LIVE_INGEST_TOKEN.
 */
export const Route = createFileRoute("/api/public/live/fills")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authLiveIngest, ingestLiveLogs, MAX_LOGS_PER_POST } = await import("@/lib/live-fills.server");
        const denied = await authLiveIngest(request);
        if (denied) return denied;
        const body = (await request.json().catch(() => null)) as { logs?: unknown } | null;
        if (!body || !Array.isArray(body.logs) || body.logs.length > MAX_LOGS_PER_POST)
          return Response.json({ status: "invalid", reason: `logs: array de até ${MAX_LOGS_PER_POST}` }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const result = await ingestLiveLogs(supabaseAdmin, body.logs as never);
        if (result.matches.length) {
          const { currentWaitUntil } = await import("@/lib/worker-context");
          const waitUntil = currentWaitUntil(request);
          const { detectWalletMatchEvents } = await import("@/lib/integrity-monitor.server");
          const work = detectWalletMatchEvents(supabaseAdmin, Date.now(), Date.now() + 20_000, result.matches).catch(() => null);
          if (waitUntil) waitUntil(work); else await work;
        }
        return Response.json({ status: "ok", ...result });
      },
    },
  },
});
