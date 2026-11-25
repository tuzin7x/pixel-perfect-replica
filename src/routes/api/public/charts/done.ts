import { createFileRoute } from "@tanstack/react-router";

/** The PNG of one chart card (base64), sent to Telegram by the site. Bearer LIVE_INGEST_TOKEN. */
export const Route = createFileRoute("/api/public/charts/done")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authLiveIngest } = await import("@/lib/live-fills.server");
        const denied = await authLiveIngest(request);
        if (denied) return denied;
        const body = await request.json().catch(() => null);
        const b64 = String(body?.png ?? "");
        if (b64.length > 7_000_000) return Response.json({ status: "error", reason: "imagem grande demais" }, { status: 413 });
        const png = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deliverChart } = await import("@/lib/chart-jobs.server");
        try {
          return Response.json({ status: "ok", ...(await deliverChart(supabaseAdmin, String(body?.key ?? ""), png)) }, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ status: "error", reason: e instanceof Error ? e.message.slice(0, 200) : "erro" }, { status: 400 });
        }
      },
    },
  },
});
