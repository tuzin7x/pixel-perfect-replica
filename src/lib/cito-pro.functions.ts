import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const CITO_WEBHOOK_URL = "https://screenshot-to-story-504.lovable.app/api/public/webhooks/cito";

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("Acesso restrito a administradores.");
}

type Count = number | null;
async function count(db: any, table: string, filter?: (q: any) => any): Promise<Count> {
  let q = db.from(table).select("id", { count: "exact", head: true });
  if (filter) q = filter(q);
  const { count: n, error } = await q;
  return error ? null : (n ?? 0);
}

/**
 * Admin-only status of the CitoAPI Pro integration. Says only whether each
 * secret exists (never its value). The quota comes from Cito's `/health`,
 * which never counts as a request. Reads the admin-only tables of migration
 * 0100 with the service role after the admin check.
 */
export const getCitoProStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const c = await import("@/lib/cito.server");
    const { citoProState } = await import("@/lib/engine/cito-pro");
    const { CITO_SUBSCRIBE_EVENTS } = await import("@/lib/cito-webhook");
    const { CITO_COLLECT_JOB, CITO_LINK_JOB } = await import("@/lib/cito-collector.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const flag = c.citoProEnabled(), hasKey = c.hasCitoKey(), hasWebhookSecret = c.hasCitoWebhookSecret();
    let quota: { tier: string | null; remaining: number | null; limit: number | null; resetsAt: string | null } | null = null;
    let quotaError: string | null = null;
    if (hasKey) {
      try { const q = await c.citoQuota(); quota = { tier: q.tier, remaining: q.remaining, limit: q.limit, resetsAt: q.resetsAt }; }
      catch (e) { quotaError = e instanceof Error ? e.message : "Falha ao verificar a cota."; }
    }
    const [webhooks, vetoes, mapLines, odds, links, lastHook, logs] = await Promise.all([
      count(db, "cito_webhook_events"),
      count(db, "cito_series_vetoes"),
      count(db, "cito_map_player_stats"),
      count(db, "cito_odds_observations"),
      count(db, "external_ids", (q) => q.eq("source_id", "cito").eq("entity_type", "match")),
      db.from("cito_webhook_events").select("event,received_at,is_test,processing_status,error_code").order("received_at", { ascending: false }).limit(1),
      db.from("data_sync_logs").select("job_type,status,started_at,error_message,details").in("job_type", [CITO_LINK_JOB, CITO_COLLECT_JOB])
        .order("started_at", { ascending: false }).limit(20),
    ]);
    const logRows = (logs.data ?? []) as Array<{ job_type: string; status: string; started_at: string; error_message: string | null; details: any }>;
    const pick = (job: string) => logRows.find((r) => r.job_type === job) ?? null;
    const errors = logRows.filter((r) => r.error_message).slice(0, 5)
      .map((r) => ({ job: r.job_type, at: r.started_at, message: String(r.error_message).slice(0, 200) }));
    const migrationApplied = webhooks !== null && vetoes !== null && mapLines !== null && odds !== null;
    const state = citoProState({ flag, hasKey, hasWebhookSecret, tier: quota?.tier ?? null });
    return {
      state, flag, hasKey, hasWebhookSecret, migrationApplied,
      quota, quotaError, counters: c.citoProCounters(),
      webhookUrl: CITO_WEBHOOK_URL, subscribeEvents: [...CITO_SUBSCRIBE_EVENTS],
      lastWebhook: lastHook.error ? null : (lastHook.data?.[0] ?? null),
      counts: { webhooks, vetoes, mapLines, odds, links },
      lastLink: pick(CITO_LINK_JOB), lastCollect: pick(CITO_COLLECT_JOB), errors,
      checklist: [
        { id: "plan", label: "Assinar o plano Pro (ou Scale) da CitoAPI", done: quota?.tier ? ["PRO", "BUSINESS", "ENTERPRISE"].includes(quota.tier.toUpperCase()) : false },
        { id: "key", label: "Secret CITO_API_KEY no Lovable (a mesma chave, agora no plano pago)", done: hasKey },
        { id: "migration", label: "Migração 0100_cito_pro.sql aplicada", done: migrationApplied },
        { id: "flag", label: "Secret CITO_PRO_ENABLED = true no Lovable", done: flag },
        { id: "webhook", label: "Criar o webhook na Cito com a URL abaixo e os 4 eventos; copiar o segredo mostrado uma vez", done: hasWebhookSecret },
        { id: "secret", label: "Secret CITO_WEBHOOK_SECRET no Lovable (o segredo do webhook)", done: hasWebhookSecret },
        { id: "test", label: "Enviar um teste pela Cito e ver 'último webhook' (teste) aqui", done: Boolean(lastHook.data?.[0]) },
      ],
    };
  });
