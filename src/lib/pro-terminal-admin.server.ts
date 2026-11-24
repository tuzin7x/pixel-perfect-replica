import { validateTerminalWallet, WALLET_INCREMENTAL_LEASE_MS } from "./pro-terminal-contracts";

/** Global watchlist writes are server-only and admin-only; never modify stored trade history. */
// Speed (owner 2026-11-24): every staff server call checked the role in the database first (one extra round trip).
// A "yes" is kept 60 s in this server's memory; a "no" is never kept, and removing a role takes effect within 60 s.
const staffOk = new Map<string, number>();
export async function assertTerminalAdmin(context: { supabase: any; userId: string }) {
  const at = staffOk.get(context.userId);
  if (at && Date.now() - at < 60_000) return;
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) { staffOk.delete(context.userId); throw new Error("Acesso restrito a administradores."); }
  staffOk.set(context.userId, Date.now());
}

/** Owner only (2026-11-23): Administração, member roles and anything that moves the owner's real money. */
export async function assertOwner(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
  if (error || data !== true) throw new Error("Acesso restrito ao dono do site.");
}

/** The person who holds the server-side real account (not a role): every order, limit and real-money switch. */
export async function assertRealAccountHolder(context: { userId: string }) {
  const { holdsRealAccount } = await import("./real-account");
  if (!holdsRealAccount(context.userId)) throw new Error("Esta é a conta real de outra pessoa. Use a sua própria carteira em Carteira.");
}

/** Owner or admin (exact roles, not moderator): Administração and granting moderator. */
export async function administratorRoles(userId: string): Promise<{ owner: boolean; admin: boolean }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any).from("user_roles").select("role").eq("user_id", userId).in("role", ["owner", "admin"]);
  const roles = new Set<string>((data ?? []).map((r: any) => r.role));
  return { owner: roles.has("owner"), admin: roles.has("admin") || roles.has("owner") };
}
export async function assertAdministrator(context: { supabase: any; userId: string }) {
  const r = await administratorRoles(context.userId);
  if (!r.admin) throw new Error("Acesso restrito ao dono e aos administradores.");
}

export async function addTerminalWallet(db: any, input: ReturnType<typeof validateTerminalWallet>) {
  const { data: existing, error: readError } = await db
    .from("wallet_addresses")
    .select("id,address")
    .eq("address", input.address)
    .maybeSingle();
  if (readError) throw new Error("Não foi possível consultar a carteira.");
  const values = { is_watched: true, ...(input.alias ? { alias: input.alias } : {}) };
  // Preserve discovery source, first observation, metadata and every trade on an existing wallet.
  const q = existing
    ? db.from("wallet_addresses").update(values).eq("id", existing.id)
    : db
        .from("wallet_addresses")
        .insert({ address: input.address, alias: input.alias, source: "manual", is_watched: true });
  const { error } = await q;
  if (error) throw new Error("Não foi possível adicionar a carteira à lista de acompanhamento.");
  return { address: input.address };
}

async function checkpointSize(db: any): Promise<number | null> {
  try {
    const { data } = await db.from("wallet_incremental_checkpoints").select("checkpoint").limit(1).maybeSingle();
    return data?.checkpoint ? JSON.stringify(data.checkpoint).length : null;
  } catch {
    return null;
  }
}

/** Read operational logs only after the server function has checked the admin role. */
export async function readTerminalSyncStatus(db: import("./pro-terminal-readers").Db) {
  const { data, error } = await db
    .from("wallet_sync_runs")
    .select(
      "run_started_at,run_completed_at,error_count,metadata,duration_ms,wallets_processed,trades_inserted,trades_skipped",
    )
    .order("run_started_at", { ascending: false })
    .limit(5);
  if (error) throw new Error("Não foi possível consultar o status da coleta.");
  const run = data?.[0];
  if (!run) return null;
  const metadata =
    run.metadata && typeof run.metadata === "object" && !Array.isArray(run.metadata)
      ? run.metadata
      : {};
  const recorded = typeof metadata.status === "string" ? metadata.status : null;
  // Past two lease windows an incremental worker has exceeded the allowed runtime.
  // Keep the original timestamps and the unfinished log for the next investigation.
  const interrupted =
    metadata.mode === "incremental" &&
    Date.now() - Date.parse(run.run_started_at) > 2 * WALLET_INCREMENTAL_LEASE_MS;
  const status = !run.run_completed_at
    ? interrupted
      ? "interrupted"
      : "running"
    : recorded === "error" || recorded === "partial" || recorded === "deferred"
      ? recorded
      : run.error_count > 0
        ? "partial"
        : "success";
  const count = (value: unknown) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const object = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const measured = object(metadata.latency);
  const recentThrottledRuns = (data ?? []).filter(row => {
    const meta = object(row.metadata);
    return Array.isArray(meta?.issues) && meta.issues.some(issue => typeof issue === "string" && /HTTP 429\b/.test(issue));
  }).length;
  const stage = (key: string) => {
    const entry = object(measured?.[key]);
    return { n: count(entry?.n), p50: count(entry?.p50), p95: count(entry?.p95) };
  };
  return {
    status,
    created_at: run.run_started_at,
    completed_at: run.run_completed_at,
    duration_ms: count(run.duration_ms),
    diagnostics: {
      recentThrottledRuns,
      pendingPages: count(metadata.pendingPages),
      historyJobs: count(metadata.historyJobs),
      requestCount: count(metadata.requestCount),
      headRequests: count(metadata.headRequests),
      historyRequests: count(metadata.historyRequests),
      coverage: recorded === "partial" ? "partial" : "not_attested",
      // Incident 2026-11-23: rounds that ran with errors and stored nothing, and the checkpoint size (cap 4 MB).
      stalledRuns: (data ?? []).filter((row) => row.error_count > 0 && !row.trades_inserted).length,
      checkpointBytes: await checkpointSize(db),
    },
    ...(measured
      ? {
          latency: {
            source: stage("sourceMs"),
            head: stage("headSourceMs"),
            history: stage("historySourceMs"),
            ingestion: stage("ingestionMs"),
            processing: stage("processingMs"),
          },
        }
      : {}),
    metrics: {
      marketsAvailable: count(metadata.marketsAvailable),
      marketsProcessed: count(metadata.marketsProcessed),
      walletsDiscovered: count(metadata.walletsDiscovered),
      walletsProcessed: count(run.wallets_processed),
      tradesReceived: count(metadata.tradesReceived),
      tradesInserted: count(run.trades_inserted),
      tradesSkipped: count(run.trades_skipped),
      errors: count(run.error_count),
      crossPageChecked: count(metadata.crossPageChecked),
      crossPageCapped: count(metadata.crossPageCapped),
      crossPageUnavailable: count(metadata.crossPageUnavailable),
      stoppedByDeadline:
        typeof metadata.stoppedByDeadline === "boolean" ? metadata.stoppedByDeadline : null,
    },
  };
}
