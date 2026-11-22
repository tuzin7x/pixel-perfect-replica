import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { authorizedWalletWorkflow } from "@/lib/cron-oidc.server";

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
        const workflow = authFailure ? await authorizedWalletWorkflow(request) : false;
        if (authFailure && !workflow) return authFailure;
        const { searchParams } = new URL(request.url);
        const requested = searchParams.get("mode");
        const enabled = process.env.WALLET_INCREMENTAL_ENABLED === "true";
        const mode =
          requested === "incremental" || (workflow && requested === "live" && enabled)
            ? "incremental"
            : "full";
        if (mode === "incremental" && !enabled)
          return Response.json(
            { status: "error", reason: "incremental_disabled" },
            { status: 503 },
          );
        const collect = async () => {
          if (mode === "incremental") {
            const [{ runWalletIncrementalCloud }, { supabaseAdmin }] = await Promise.all([
              import("@/lib/wallet-incremental-cloud.server"),
              import("@/integrations/supabase/client.server"),
            ]);
            return runWalletIncrementalCloud(supabaseAdmin);
          }
          const { runWalletSync } = await import("@/lib/wallet-sync.server");
          return runWalletSync(mode);
        };
        const { currentWaitUntil } = await import("@/lib/worker-context");
        // The manual GitHub workflow expects the result, not an acceptance receipt.
        const waitUntil =
          workflow || searchParams.get("wait") === "1" ? null : currentWaitUntil(request);

        if (waitUntil) {
          waitUntil(
            collect().catch((e) => {
              console.error("Wallet sync failed:", e);
            }),
          );
          return Response.json({ status: "accepted", mode }, { status: 202 });
        }

        try {
          const result = await collect();
          return Response.json(result, {
            status: result.status === "error" ? 502 : result.status === "deferred" ? 503 : 200,
          });
        } catch {
          return Response.json(
            { status: "error", reason: "wallet_collect_failed" },
            { status: 502 },
          );
        }
      },
    },
  },
});
