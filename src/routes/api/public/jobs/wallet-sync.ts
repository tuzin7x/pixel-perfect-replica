import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/jobs/wallet-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        const { currentWaitUntil } = await import("@/lib/worker-context");
        const waitUntil = currentWaitUntil(request);
        if (!waitUntil) {
          return Response.json(
            { status: "error", reason: "worker_context_missing" },
            { status: 503 },
          );
        }
        const { handleWalletCollection } = await import("@/features/terminal/server/wallet-collection.server");
        return handleWalletCollection("incremental", waitUntil);
      },
    },
  },
});
