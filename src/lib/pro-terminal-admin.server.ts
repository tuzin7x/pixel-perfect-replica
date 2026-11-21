import { validateTerminalWallet } from "./pro-terminal-contracts";

/** Global watchlist writes are server-only and admin-only; never modify stored trade history. */
export async function assertTerminalAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw new Error("Acesso restrito a administradores.");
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

/** Read operational logs only after the server function has checked the admin role. */
export async function readTerminalSyncStatus(db: import("./pro-terminal-readers").Db) {
  const { data, error } = await db
    .from("wallet_sync_runs")
    .select("run_started_at,run_completed_at,error_count,metadata,duration_ms")
    .order("run_started_at", { ascending: false })
    .limit(1);
  if (error) throw new Error("Não foi possível consultar o status da coleta.");
  const run = data?.[0];
  if (!run) return null;
  const metadata =
    run.metadata && typeof run.metadata === "object" && !Array.isArray(run.metadata)
      ? run.metadata
      : {};
  const recorded = typeof metadata.status === "string" ? metadata.status : null;
  const status = !run.run_completed_at
    ? "running"
    : run.error_count > 0
      ? "partial"
      : recorded === "partial" || recorded === "error"
        ? recorded
        : "success";
  return { status, created_at: run.run_started_at, duration_ms: run.duration_ms };
}
