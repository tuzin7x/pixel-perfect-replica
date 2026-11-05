import { authorizedCronRequest } from "@/lib/cron-oidc.server";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Endpoint exclusivo para cron, nunca para o navegador.
 * Agendamento: GitHub Actions (veja .github/workflows/cs2-sync.yml).
 * Requer site publicado; valida token OIDC assinado pelo GitHub Actions.
 */
export const Route = createFileRoute("/api/cron/pandascore")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await authorizedCronRequest(request))) {
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }

        const requested=new URL(request.url).searchParams.get("mode");
        const mode: "live"|"full"|"history_daily"|"history_2026"|"history_cs2"|"rosters" =
          requested==="live"?"live":
          requested==="rosters"?"rosters":
          requested==="history_2026"?"history_2026":
          requested==="history_cs2"?"history_cs2":
          requested==="history_daily"?"history_daily":"full";
        const { runScheduledSync } = await import("@/lib/scheduled-sync.server");
        return runScheduledSync(mode);
      },
    },
  },
});
