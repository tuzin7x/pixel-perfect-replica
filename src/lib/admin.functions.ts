import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PROVIDERS, PROVIDER_ENV } from "@/lib/providers/registry";

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("Acesso restrito a administradores.");
}

/** Diz apenas se cada credencial existe no servidor — nunca o valor. */
export const getProviderEnvStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return Object.fromEntries(
      Object.entries(PROVIDER_ENV).map(([id, keys]) => [
        id,
        {
          implemented: PROVIDERS[id]?.implemented ?? false,
          credentials: keys.map((k) => ({ name: k, present: Boolean(process.env[k]) })),
        },
      ]),
    );
  });

/**
 * Atualização manual. Registra a tentativa no histórico com o resultado real.
 * Enquanto o provedor não tem integração, o registro mostra o erro em vez de fingir sucesso.
 */
export const runManualSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { sourceId: string }) => {
    if (!input || typeof input.sourceId !== "string" || !(input.sourceId in PROVIDERS)) {
      throw new Error("Fonte inválida.");
    }
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Isolated research runner owns its atomic lease/log/rate gate; never uses
    // the feed or settlement paths, nor the generic check-then-insert guard.
    if (data.sourceId === "liquipedia") {
      const { runLiquipediaRosterResearch } = await import("@/lib/liquipedia-rosters.server");
      const result = await runLiquipediaRosterResearch(supabaseAdmin, context.userId);
      return { status: result.status === "success" || result.status === "skipped" ? "success" as const : "error" as const,
        message: result.message };
    }
    const provider = PROVIDERS[data.sourceId];
    const startedAt = new Date().toISOString();

    // Log at the start instead of after a potentially long import.
    // This makes a running sync visible when the admin page is refreshed.
    const recent = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: active, error: activeError } = await supabaseAdmin.from("data_sync_logs")
      .select("id")
      .eq("source_id", data.sourceId)
      .eq("status", "running")
      .gte("started_at", recent)
      .limit(1);
    if (activeError) throw new Error("Falha ao verificar sincronizações ativas.");
    if (active?.length) {
      return { status: "error" as const, message: "Já existe uma sincronização em andamento. Aguarde sua conclusão antes de iniciar outra." };
    }

    const { data: run, error: startError } = await supabaseAdmin.from("data_sync_logs").insert({
      source_id: data.sourceId,
      job_type: "manual",
      status: "running",
      started_at: startedAt,
      triggered_by: context.userId,
    }).select("id").single();
    if (startError || !run) throw new Error("Falha ao iniciar o registro de sincronização.");

    let status: "success" | "error" = "error";
    let message: string;
    let fetched = 0;
    let imported = 0;
    if (data.sourceId === "pandascore") {
      try {
        const { syncPandascoreSchedule } = await import("@/lib/providers/pandascore.server");
        const result = await syncPandascoreSchedule();
        fetched = result.fetched;
        imported = result.imported;
        status = "success";
        message = "PandaScore: " + imported + " partidas reais importadas/atualizadas.";
      } catch (err) {
        message = err instanceof Error ? err.message : "Erro inesperado na PandaScore.";
      }
    } else if (data.sourceId === "hltv") {
      message = "Coleta bloqueada: a HLTV.org só pode ser acessada com autorização ou licença.";
    } else if (!provider?.implemented) {
      message = "Esta fonte não possui uma rotina automática de importação autorizada. Nenhum dado foi coletado.";
    } else {
      message = "Sem rotina de sincronização registrada.";
    }

    const { error } = await supabaseAdmin.from("data_sync_logs").update({
      status,
      items_fetched: fetched,
      items_upserted: imported,
      finished_at: new Date().toISOString(),
      error_message: message,
    }).eq("id", run.id);
    if (error) throw new Error(`Falha ao registrar sincronização: ${error.message}`);
    await supabaseAdmin
      .from("data_sources")
      .update(status === "success" ? {
        status: "connected",
        enabled: true,
        last_sync_at: new Date().toISOString(),
        last_error: null,
      } : { last_error: message })
      .eq("id", data.sourceId);
    return { status, message };
  });

/**
 * Importação retrospectiva separada: até 600 jogos encerrados da PandaScore.
 * Disparo consciente pelo admin para respeitar cota de chamadas da API.
 */
export const importHistoricalMatches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - 20 * 60_000).toISOString();
    const { data: active, error: runningError } = await supabaseAdmin.from("data_sync_logs")
      .select("id").eq("source_id", "pandascore")
      .eq("status", "running").gte("started_at", since).limit(1);
    if (runningError) throw new Error("Falha ao verificar histórico de sincronizações.");
    if (active?.length) throw new Error("Outra importação PandaScore está em andamento.");
    const { data: job, error: jobError } = await supabaseAdmin.from("data_sync_logs").insert({
      source_id: "pandascore",
      job_type: "historical",
      status: "running",
      started_at: new Date().toISOString(),
      triggered_by: context.userId,
    }).select("id").single();
    if (jobError || !job) throw new Error("Falha ao registrar importação histórica.");
    try {
      const { syncPandascoreSchedule } = await import("@/lib/providers/pandascore.server");
      const result = await syncPandascoreSchedule("history");
      // Import and model evaluation are separate outcomes. An unavailable
      // prediction model does not make a successful API import look like a failure.
      let modelStatus: Awaited<ReturnType<typeof import("@/lib/engine/prediction-jobs.server")["updatePredictionHistory"]>> | null = null;
      let modelError: string | null = null;
      try {
        const { updatePredictionHistory } = await import("@/lib/engine/prediction-jobs.server");
        modelStatus = await updatePredictionHistory();
      } catch (err) {
        modelError = err instanceof Error ? err.message.slice(0, 200) : "Erro ao avaliar o modelo.";
      }
      const { error } = await supabaseAdmin.from("data_sync_logs").update({
        status: "success", finished_at: new Date().toISOString(),
        items_fetched: result.fetched, items_upserted: result.imported,
        error_message: modelError ?? modelStatus?.skippedReason ?? null,
        details: {
          mode: "history",
          modelHistoricFixtures: modelStatus?.historicFixtures ?? null,
          modelEvaluated: modelStatus?.evaluated ?? null,
          modelPredictionsInserted: modelStatus?.predictionsInserted ?? null,
          modelPredictionsResolved: modelStatus?.predictionsResolved ?? null,
          modelSkippedReason: modelStatus?.skippedReason ?? null,
          learnedModelEvaluated: modelStatus?.learnedModelEvaluated ?? null,
          learnedModelEligible: modelStatus?.learnedModelEligible ?? null,
          learnedTrainSize: modelStatus?.learnedTrainSize ?? null,
          learnedHoldoutSize: modelStatus?.learnedHoldoutSize ?? null,
          learnedHoldoutBrier: modelStatus?.learnedHoldoutBrier ?? null,
          learnedBaselineBrier: modelStatus?.learnedBaselineBrier ?? null,
          learnedHoldoutAccuracy: modelStatus?.learnedHoldoutAccuracy ?? null,
          learnedBaselineAccuracy: modelStatus?.learnedBaselineAccuracy ?? null,
          eloChallenger: modelStatus?.eloChallenger ?? null,
          modelError,
        },
      }).eq("id", job.id);
      if (error) throw new Error("Falha ao registrar fim da importação.");
      return { ...result, modelStatus, modelError };
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 260) : "Erro desconhecido";
      await supabaseAdmin.from("data_sync_logs").update({
        status: "error", finished_at: new Date().toISOString(), error_message: message,
      }).eq("id", job.id);
      throw new Error(message);
    }
  });

/** Admin-only, read-only operational proof from actual job and forecast rows.
 * A deployed route or configured schedule alone does not prove a running job.
 * Missing shadow tables / denied counts must be "indisponível", not zero. */
export const getAutomationSetupStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assessJob } = await import("@/lib/engine/integration-health");
    const { SHADOW_CHAMPION, SHADOW_CHALLENGER } = await import("@/lib/engine/shadow-forecast");
    const { summarizeShadowCoverage } = await import("@/lib/shadow-coverage");
    const now = Date.now();
    const types = ["scheduled_full", "scheduled_live", "scheduled_settlement"];
    const [logResult, latest, pending, settled, voided, windowRows] = await Promise.all([
      supabaseAdmin.from("data_sync_logs")
        .select("job_type,status,started_at,finished_at,error_message")
        .eq("source_id", "pandascore").in("job_type", types)
        .order("started_at", { ascending: false }).limit(180),
      supabaseAdmin.from("shadow_forecasts")
        .select("created_at,scheduled_at,model_version,outcome")
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabaseAdmin.from("shadow_forecasts").select("id", { count: "exact", head: true }).eq("outcome", "pending"),
      supabaseAdmin.from("shadow_forecasts").select("id", { count: "exact", head: true }).eq("outcome", "settled"),
      supabaseAdmin.from("shadow_forecasts").select("id", { count: "exact", head: true }).eq("outcome", "void"),
      // Read one extra to signal that the preview is capped. Never imply
      // coverage of every fixture if more than 300 are currently eligible.
      supabaseAdmin.from("matches").select("id,status,scheduled_at,fetched_at,format,team1_id,team2_id")
        .in("status", ["upcoming", "postponed"]).not("team1_id", "is", null).not("team2_id", "is", null)
        .gt("scheduled_at", new Date(now + 60_000).toISOString())
        .lte("scheduled_at", new Date(now + 24 * 3_600_000).toISOString())
        .order("scheduled_at", { ascending: true }).order("id", { ascending: true }).limit(301),
    ]);
    if (logResult.error) throw new Error("Não foi possível conferir os jobs automáticos.");
    const windowFixtures = (windowRows.data ?? []).slice(0, 300);
    const registered: Array<{ match_id: string; model_version: string; team1_id: string; team2_id: string; format: string; scheduled_at: string; outcome: string }> = [];
    let coverageError = Boolean(windowRows.error);
    if (!coverageError) {
      // Avoid exceeding URL/query parameter limits with a single large IN.
      for (let offset = 0; offset < windowFixtures.length; offset += 75) {
        const ids = windowFixtures.slice(offset, offset + 75).map(f => f.id);
        const { data, error } = await supabaseAdmin.from("shadow_forecasts")
          .select("match_id,model_version,team1_id,team2_id,format,scheduled_at,outcome").in("match_id", ids);
        if (error) { coverageError = true; break; }
        registered.push(...(data ?? []));
      }
    }
    const shadowCoverage = coverageError ? null : summarizeShadowCoverage(
      windowFixtures, registered, now, SHADOW_CHAMPION, SHADOW_CHALLENGER,
      (windowRows.data?.length ?? 0) > 300,
    );
    const rows = logResult.data ?? [];
    const by = (jobType: string) => rows.filter(r => r.job_type === jobType);
    const jobs = [
      assessJob({ id: "scheduled_full", label: "Agenda completa (15 min)",
        rows: by("scheduled_full"), expectedEveryMs: 15 * 60_000, now }),
      assessJob({ id: "scheduled_live", label: "Partidas ao vivo (3-5 min)",
        rows: by("scheduled_live"), expectedEveryMs: 5 * 60_000, now }),
      assessJob({ id: "scheduled_settlement", label: "Liquidação de palpites (5 min)",
        rows: by("scheduled_settlement"), expectedEveryMs: 5 * 60_000, now, backoff: null }),
    ];
    const shadowAvailable = !latest.error && !pending.error && !settled.error && !voided.error;
    return {
      authMode: "GitHub OIDC + agendamento gerenciado",
      // "Ready" describes the route implementation, not a verified execution.
      endpointReady: true,
      checkedAt: new Date(now).toISOString(),
      lastRun: rows.find(r => r.job_type === "scheduled_full" || r.job_type === "scheduled_live") ?? null,
      jobs,
      shadow: shadowAvailable ? {
        available: true, pending: pending.count ?? 0, settled: settled.count ?? 0,
        voided: voided.count ?? 0, latestRecordedAt: latest.data?.created_at ?? null,
        coverage: shadowCoverage,
      } : {
        available: false, pending: null, settled: null, voided: null, latestRecordedAt: null,
        coverage: null,
      },
      frequency: { liveMinutes: 5, scheduleMinutes: 15, settlementMinutes: 5 },
      publishedUrl: "https://screenshot-to-story-504.lovable.app",
    };
  });


/** Admin diagnostic: run the same safe pre-match snapshot/backtest job used
 * by the cron. No model output is generated unless historical samples qualify.
 */
export const runPredictionEvaluation = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context})=>{
    await assertAdmin(context);
    const {updatePredictionHistory}=await import("@/lib/engine/prediction-jobs.server");
    return updatePredictionHistory();
  });
