import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * A consulta de status só é acionada na interface por um administrador.
 * Restrição no banco reduz chamadas desnecessárias entre abas/reloads.
 * Não substitui um scheduler em produção; funciona também no Preview.
 */
/** Steps that would start after this budget are deferred to the next run. */
const BROWSER_LIVE_SETTLE_BUDGET_MS = 25_000;

export const refreshLiveMatchStatuses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId, _role: "admin",
    });
    if (roleError || !isAdmin) throw new Error("Atualização ao vivo restrita à administração.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data: last, error: checkError } = await supabaseAdmin.from("data_sync_logs")
      .select("id,status,started_at")
      .eq("source_id", "pandascore")
      .eq("job_type", "browser_live")
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(1);
    if (checkError) throw new Error("Não foi possível verificar a última atualização.");
    if (last?.length) {
      return { status: "cached" as const, updated: 0, checked: 0, running: null };
    }

    // Avoid issuing a second request during a scheduled/manual full sync.
    const activeSince = new Date(Date.now() - 10 * 60_000).toISOString();
    const { data: active, error: activeError } = await supabaseAdmin.from("data_sync_logs")
      .select("id")
      .eq("source_id", "pandascore")
      .eq("status", "running")
      .gte("started_at", activeSince)
      .limit(1);
    if (activeError) throw new Error("Não foi possível conferir a sincronização.");
    if (active?.length) {
      return { status: "busy" as const, updated: 0, checked: 0, running: null };
    }

    const startedAt = new Date().toISOString();
    const { data: log, error: logError } = await supabaseAdmin.from("data_sync_logs")
      .insert({
        source_id: "pandascore",
        status: "running",
        job_type: "browser_live",
        started_at: startedAt,
        triggered_by: context.userId,
      }).select("id").single();
    if (logError || !log) throw new Error("Falha ao registrar atualização ao vivo.");

    // The work also goes to waitUntil: a closed tab used to cancel this request mid-way and
    // leave the row `running` until the reaper closed it as an error (keep-alive.ts).
    const run = async () => {
      try {
        const { refreshPandascoreLiveMatches } = await import("@/lib/providers/pandascore-live.server");
        const result = await refreshPandascoreLiveMatches();
        // Settle immediately when a final official result was just saved.
        // Only the settlement ledgers run here, under a time budget: recording
        // picks, analyses and shadow forecasts stays in the scheduled jobs.
        // Running them inline got this request killed at the 3-min reaper.
        const { settlePendingLedgers } = await import("@/lib/settlement/settlement.server");
        const settlement = await settlePendingLedgers(supabaseAdmin, {
          deadline: Date.parse(startedAt) + BROWSER_LIVE_SETTLE_BUDGET_MS,
        });
        await Promise.all([
          supabaseAdmin.from("data_sync_logs").update({
            status: settlement.issues.length ? "partial" : "success",
            finished_at: new Date().toISOString(),
            items_fetched: result.checked,
            items_upserted: result.updated,
            error_message: settlement.issues.length
              ? "Liquidação parcial: " + settlement.issues.join(" | ").slice(0, 250)
              : "Verificação de partidas em andamento e encerradas.",
            details: { settlement },
          }).eq("id", log.id),
          supabaseAdmin.from("data_sources").update({
            last_sync_at: new Date().toISOString(),
            last_error: null,
            status: "connected",
          }).eq("id", "pandascore"),
        ]);
        return { status: "success" as const, ...result };
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 200) : "Falha ao consultar status.";
        await supabaseAdmin.from("data_sync_logs").update({
          status: "error", finished_at: new Date().toISOString(), error_message: message,
        }).eq("id", log.id);
        throw new Error(message);
      }
    };
    const { surviveDisconnect } = await import("@/lib/keep-alive");
    const { currentWaitUntil } = await import("@/lib/worker-context");
    return surviveDisconnect(run(), currentWaitUntil());
  });
