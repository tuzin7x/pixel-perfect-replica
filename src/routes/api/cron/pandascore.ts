import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";

function authorized(request: Request): boolean {
  const secret = process.env.CS2_CRON_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const left = Buffer.from(token);
  const right = Buffer.from(secret);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Endpoint exclusivo para cron, nunca para o navegador.
 * Agendamento: GitHub Actions (veja .github/workflows/cs2-sync.yml).
 * Requer um site publicado e CS2_CRON_SECRET configurado no backend.
 */
export const Route = createFileRoute("/api/cron/pandascore")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!process.env.CS2_CRON_SECRET || Buffer.byteLength(process.env.CS2_CRON_SECRET) < 32) {
          return Response.json({ error: "Agendamento não configurado." }, { status: 503 });
        }
        if (!authorized(request)) {
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        }

        const mode = new URL(request.url).searchParams.get("mode") === "live" ? "live" : "full";
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const runningAfter = new Date(Date.now() - 10 * 60_000).toISOString();
        const { data: active, error: queryError } = await supabaseAdmin
          .from("data_sync_logs")
          .select("id")
          .eq("source_id", "pandascore")
          .eq("status", "running")
          .gte("started_at", runningAfter)
          .limit(1);
        if (queryError) return Response.json({ error: "Falha ao verificar execução." }, { status: 500 });
        if (active?.length) return Response.json({ status: "skipped", reason: "already_running" }, { status: 202 });

        const startedAt = new Date().toISOString();
        const { data: job, error: startError } = await supabaseAdmin.from("data_sync_logs")
          .insert({
            source_id: "pandascore",
            job_type: mode === "live" ? "scheduled_live" : "scheduled_full",
            started_at: startedAt,
            status: "running",
          })
          .select("id")
          .single();
        if (startError || !job) {
          return Response.json({ error: "Falha ao registrar sincronização." }, { status: 500 });
        }

        try {
          const { syncPandascoreSchedule } = await import("@/lib/providers/pandascore.server");
          const result = await syncPandascoreSchedule(mode);
          const finishedAt = new Date().toISOString();
          const [log, source] = await Promise.all([
            supabaseAdmin.from("data_sync_logs").update({
              status: "success",
              finished_at: finishedAt,
              items_fetched: result.fetched,
              items_upserted: result.imported,
              error_message: null,
            }).eq("id", job.id),
            supabaseAdmin.from("data_sources").update({
              status: "connected",
              enabled: true,
              last_sync_at: finishedAt,
              last_error: null,
            }).eq("id", "pandascore"),
          ]);
          if (log.error || source.error) throw new Error("Falha ao registrar conclusão.");
          return Response.json({ status: "success", mode, ...result });
        } catch (error) {
          // Never expose secrets or upstream payloads in HTTP errors.
          const message = error instanceof Error ? error.message.slice(0, 300) : "Erro desconhecido";
          await Promise.all([
            supabaseAdmin.from("data_sync_logs").update({
              status: "error",
              finished_at: new Date().toISOString(),
              error_message: message,
            }).eq("id", job.id),
            supabaseAdmin.from("data_sources").update({
              last_error: message,
            }).eq("id", "pandascore"),
          ]);
          return Response.json({ status: "error", message: "Falha na sincronização; consulte os logs do administrador." }, { status: 500 });
        }
      },
    },
  },
});
