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
          const { fastLiveAlerts } = await import("@/lib/fast-alerts.server");
          const { sendTelegramAlerts } = await import("@/lib/alerts.server");
          // Fast path first (known suspicious and elite wallets, on these fills only), Telegram right after it, then
          // the full recomputation of the touched matches (owner 2026-11-24: alerts in seconds, not minutes).
          const work = (async () => {
            // Known/elite wallets and behaviour (side switch, exit before the match, repeated big buys, new account +
            // big money) at the same time, on the wallets that just traded only (same rules and keys as the full run);
            // one Telegram pass right after them.
            const byMatch = new Map<string, string[]>();
            for (const f of result.rows as any[]) { const l = byMatch.get(f.match_id) ?? []; if (!l.includes(f.wallet)) l.push(f.wallet); byMatch.set(f.match_id, l); }
            const [fast, quick] = await Promise.all([
              fastLiveAlerts(supabaseAdmin, result.rows as never).catch(() => ({ events: 0, elite: 0 })),
              detectWalletMatchEvents(supabaseAdmin, Date.now(), Date.now() + 8_000, result.matches, byMatch).catch(() => null),
            ]);
            if (fast.events || fast.elite || quick?.recorded) await sendTelegramAlerts(supabaseAdmin).catch(() => null);
            const full = await detectWalletMatchEvents(supabaseAdmin, Date.now(), Date.now() + 20_000, result.matches).catch(() => null);
            if (full && (full.recorded || full.elite)) await sendTelegramAlerts(supabaseAdmin).catch(() => null);
          })();
          if (waitUntil) waitUntil(work); else await work;
        }
        const { rows: _rows, ...summary } = result;
        return Response.json({ status: "ok", ...summary });
      },
    },
  },
});
