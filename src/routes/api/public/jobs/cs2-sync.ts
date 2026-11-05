import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Managed Lovable schedule for the PandaScore sync + official settlement.
 * GitHub Actions cron proved unreliable (runs dropped for hours), which left
 * finished games on the board and picks unsettled. Same job as
 * /api/cron/pandascore; overlapping runs are skipped by the running-log guard.
 */
export const Route = createFileRoute("/api/public/jobs/cs2-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        let mode: "live" | "full" = "live";
        try {
          const body = (await request.json()) as { mode?: unknown };
          if (body?.mode === "full") mode = "full";
          else if (body?.mode !== "live") return Response.json({ error: "Invalid mode" }, { status: 400 });
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const { runScheduledSync, chooseManagedFullMode } = await import("@/lib/scheduled-sync.server");
        // Every other "full" call advances the CS2-era history archive instead
        // (the GitHub cron that should drive it runs only a few times a day).
        const pick = async (): Promise<"live" | "full" | "history_cs2" | "rosters"> =>
          mode === "full" ? await chooseManagedFullMode() : mode;
        const { currentWaitUntil } = await import("@/lib/worker-context");
        const waitUntil = currentWaitUntil(request);
        if (waitUntil) {
          // Reply before the scheduler's ~5s timeout; the run is logged in data_sync_logs.
          // waitUntil allows ~30s after the reply: keep a 22s budget so the
          // run finishes and logs its real status instead of being killed.
          waitUntil(pick().then((run) => runScheduledSync(run, { budgetMs: 22_000 })).catch(() => undefined));
          return Response.json({ status: "accepted", mode }, { status: 202 });
        }
        return runScheduledSync(await pick());
      },
    },
  },
});
