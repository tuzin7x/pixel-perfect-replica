import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * 7x Wallet Tracker Cron Job — coleta de trades públicos da Polymarket
 *
 * Executado em intervalos de 5 segundos via managed scheduler (R31).
 * NÃO escreve em produção sem autorização explícita do dono (R00).
 *
 * Endpoint: POST /api/cron/wallet-sync
 * Modo: live (padrão) ou full (refresh completo, admin-only)
 */
export const Route = createFileRoute("/api/cron/wallet-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        let mode: "live" | "full" = "live";
        try {
          const body = (await request.json()) as { mode?: unknown };
          if (body?.mode === "full") mode = "full";
          else if (body?.mode !== undefined && body?.mode !== "live") {
            return Response.json({ error: "Invalid mode" }, { status: 400 });
          }
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }

        // Import server-side function
        const { runWalletSync } = await import("@/lib/wallet-sync.server");

        const { currentWaitUntil } = await import("@/lib/worker-context");
        const waitUntil = currentWaitUntil(request);

        if (waitUntil) {
          // Reply before timeout, continue async
          waitUntil(
            runWalletSync(mode).catch((e) => {
              console.error("Wallet sync failed:", e);
            }),
          );
          return Response.json({ status: "accepted", mode }, { status: 202 });
        }

        const result = await runWalletSync(mode);
        return Response.json(result);
      },
    },
  },
});