import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { authorizedWalletWorkflow } from "@/lib/cron-oidc.server";

export const Route = createFileRoute("/api/cron/wallet-sync")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure && !(await authorizedWalletWorkflow(request, "preflight")))
          return authFailure;
        const { walletCollectionPreflight } = await import("@/features/terminal/server/wallet-collection.server");
        return walletCollectionPreflight();
      },
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        const workflow = authFailure ? await authorizedWalletWorkflow(request, "write") : false;
        if (authFailure && !workflow) return authFailure;
        const { searchParams } = new URL(request.url);
        const requested = searchParams.get("mode");
        const mode =
          requested === "live" ? "incremental" : (requested ?? (workflow ? "incremental" : "full"));
        if (mode !== "incremental" && mode !== "full")
          return Response.json({ status: "error", reason: "invalid_mode" }, { status: 400 });
        if (workflow && mode !== "incremental")
          return Response.json(
            { status: "error", reason: "workflow_requires_incremental" },
            { status: 400 },
          );

        const { handleWalletCollection } = await import("@/features/terminal/server/wallet-collection.server");
        const { currentWaitUntil } = await import("@/lib/worker-context");
        const waitUntil =
          workflow || searchParams.get("wait") === "1" ? null : currentWaitUntil(request);
        return handleWalletCollection(mode, waitUntil);
      },
    },
  },
});
