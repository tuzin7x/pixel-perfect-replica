import { createFileRoute } from "@tanstack/react-router";

/** Chart cards waiting for a PNG (owner 2026-11-25). Bearer LIVE_INGEST_TOKEN; see src/lib/chart-jobs.server.ts. */
export const Route = createFileRoute("/api/public/charts/next")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { authLiveIngest } = await import("@/lib/live-fills.server");
        const denied = await authLiveIngest(request);
        if (denied) return denied;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { pendingChartJobs } = await import("@/lib/chart-jobs.server");
        try {
          return Response.json({ status: "ok", jobs: await pendingChartJobs(supabaseAdmin) }, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ status: "error", reason: e instanceof Error ? e.message.slice(0, 200) : "erro" }, { status: 500 });
        }
      },
    },
  },
});
