import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { runWalletSync } from "@/lib/wallet-sync.server";

/**
 * Endpoint de teste controlado para Wallet Tracker V2
 * Executado manualmente no Lovable Cloud
 *
 * USO: Acesse via Lovable Dashboard → Run Job ou Test Endpoint
 * URL: /api/cron/run-wallet-test
 * Header: Authorization: Bearer <token>
 */
export const Route = createFileRoute("/api/cron/run-wallet-test")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // 1. Autenticação
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) {
          return Response.json({
            error: "Unauthorized",
            status: 401,
          }, { status: 401 });
        }

        const { walletCollectionBlocker } = await import("@/features/terminal/server/wallet-collection.server");
        const reason = await walletCollectionBlocker("full");
        if (reason) return Response.json({ status: "error", reason }, { status: 503 });

        const results: any = {
          diagnostics: {
            timestamp: new Date().toISOString(),
            SUPABASE_URL: !!process.env.SUPABASE_URL ? "configurado" : "ausente",
            SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY ? "configurado" : "ausente",
            CRON_SECRET: !!process.env.LOVABLE_CRON_SECRET ? "configurado" : "ausente",
          },
          steps: [] as string[],
          records: {
            walletsInserted: 0,
            tradesInserted: 0,
            tradesSkipped: 0,
            anomalies: 0,
          },
          errors: [] as string[],
          status: "pending" as string,
        };

        try {
          results.steps.push("Iniciando sincronização controlada");

          // Executar sync
          const syncResult = await runWalletSync("full");

          results.steps.push("Sync concluído");
          results.records.walletsInserted = syncResult.newWallets;
          results.records.tradesInserted = syncResult.tradesPersisted;
          results.records.tradesSkipped = syncResult.tradesSkipped || 0;
          results.records.anomalies = syncResult.anomaliesDetected || 0;
          results.steps.push(`Processed: ${syncResult.marketsProcessed} markets, ${syncResult.walletsProcessed} wallets`);

          if (syncResult.errors.length > 0) {
            results.errors.push(...syncResult.errors);
          }

          results.status = syncResult.status;

        } catch (e) {
          results.errors.push(`Erro fatal: ${String(e)}`);
          results.status = "error";
        }

        return Response.json(results);
      },
    },
  },
});
