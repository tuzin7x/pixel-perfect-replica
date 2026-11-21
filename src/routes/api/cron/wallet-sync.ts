import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * 7x Wallet Tracker Cron Job — coleta e persistência de trades públicos
 *
 * Executado via managed scheduler (R31).
 * Modo padrão: full (descoberta automática + persistência)
 */
export const Route = createFileRoute("/api/cron/wallet-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        // Nunca usar "live" - sempre usar "full" para descoberta automática
        const mode: "live" | "full" = "full";

        const { runWalletSync } = await import("@/lib/wallet-sync.server");

        const { currentWaitUntil } = await import("@/lib/worker-context");
        const waitUntil = currentWaitUntil(request);

        if (waitUntil) {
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