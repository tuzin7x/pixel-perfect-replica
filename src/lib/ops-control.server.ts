/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows (migration 0187) */
/**
 * Administração e controle de risco (7x NEXT seção 15, migration 0187):
 * - module switches (`feature_flags`) with an append-only audit (`operations_audit_log`);
 * - the emergency stop: turns off `real_trading` and `copytrade_real` at once and records who pressed it
 *   (real orders exist since 2026-11-23, `trading.server.ts`, each one gated by switches, limits and geoblock);
 * - measured usage: collector rounds, requests, HTTP 429, errors, and the size of the main tables;
 * - reprocessing without duplicates: one integrity pass now (snapshots are deduplicated by `snapshotDue` and
 *   `ignoreDuplicates`, entries by (match, version)).
 */
type Db = any;
export type FlagKey = "integrity_recorder" | "integrity_paper" | "copytrade_sim" | "alerts" | "real_trading" | "copytrade_real";
export const FLAG_KEYS: FlagKey[] = ["integrity_recorder", "integrity_paper", "copytrade_sim", "alerts", "real_trading", "copytrade_real"];
const DEFAULTS: Record<FlagKey, boolean> = { integrity_recorder: true, integrity_paper: true, copytrade_sim: true, alerts: true, real_trading: false, copytrade_real: false };

/** Current switches; on a read failure the safe defaults apply (real trading always off). */
export async function readFlags(db: Db): Promise<Record<FlagKey, boolean>> {
  const out = { ...DEFAULTS };
  const { data, error } = await db.from("feature_flags").select("key,enabled");
  if (error) return out;
  for (const r of data ?? []) if ((FLAG_KEYS as string[]).includes(r.key)) out[r.key as FlagKey] = !!r.enabled;
  return out;
}

export async function setFlag(db: Db, userId: string, key: FlagKey, enabled: boolean) {
  if (!FLAG_KEYS.includes(key)) throw new Error("Módulo inválido.");
  if ((key === "real_trading" || key === "copytrade_real") && enabled) {
    const { readSettings, walletReady } = await import("./trading.server");
    const settings = await readSettings(db).catch(() => null);
    const ready = settings ? (await walletReady(db, settings).catch(() => ({ ok: false }))).ok : false;
    if (!ready) throw new Error(settings?.executor === "vps"
      ? "Ligue primeiro o servidor de Estocolmo com a chave (guia: docs/operations/copytrade-estocolmo.md)."
      : "Cadastre primeiro os segredos POLYMARKET_PRIVATE_KEY e POLYMARKET_FUNDER_ADDRESS no Lovable Cloud.");
  }
  const { error } = await db.from("feature_flags").update({ enabled, updated_by: userId, updated_at: new Date().toISOString() }).eq("key", key);
  if (error) throw new Error("Não foi possível salvar o módulo.");
  await db.from("operations_audit_log").insert({ user_id: userId, action: "flag_changed", details: { key, enabled } });
  return { key, enabled };
}

export async function emergencyStop(db: Db, userId: string) {
  const { REAL_TRADING_ENABLED } = await import("./engine/copytrade");
  await db.from("feature_flags").update({ enabled: false, updated_by: userId, updated_at: new Date().toISOString() }).in("key", ["real_trading", "copytrade_real"]);
  const flags = await readFlags(db);
  await db.from("operations_audit_log").insert({ user_id: userId, action: "emergency_stop", details: { realTradingFlag: flags.real_trading, codeEnabled: REAL_TRADING_ENABLED } });
  return { blocked: !flags.real_trading && !flags.copytrade_real, flag: flags.real_trading, codeEnabled: REAL_TRADING_ENABLED, at: Date.now() };
}

export async function reprocessIntegrityNow(db: Db, userId: string) {
  const { recordIntegrity } = await import("./integrity-recorder.server");
  const now = Date.now();
  const r = await recordIntegrity(db, now, now + 40_000);
  await db.from("operations_audit_log").insert({ user_id: userId, action: "reprocess_run", details: { matches: r.matches, snapshots: r.snapshots, entries: r.entries, errors: r.errors.length } });
  return r;
}

/** Usage of the last 24 h, measured from the collector's own run records. */
export function summarizeRuns(runs: { run_started_at: string; duration_ms: number | null; error_count: number | null; trades_inserted: number | null; metadata: any }[]) {
  let requests = 0, rate429 = 0, errors = 0, inserted = 0, errorRuns = 0;
  const durations: number[] = [];
  for (const r of runs) {
    const m = r.metadata ?? {};
    requests += Number(m.requestCount) || 0;
    const issues = JSON.stringify(m.issues ?? []);
    rate429 += (issues.match(/\b429\b/g) ?? []).length;
    errors += Number(r.error_count) || 0;
    if (Number(r.error_count) > 0) errorRuns++;
    inserted += Number(r.trades_inserted) || 0;
    if (Number.isFinite(Number(r.duration_ms))) durations.push(Number(r.duration_ms));
  }
  durations.sort((a, b) => a - b);
  return { runs: runs.length, requests, rate429, errors, errorRuns, inserted, medianDurationMs: durations.length ? durations[Math.floor(durations.length / 2)]! : null };
}

export async function readOpsControl(db: Db, now = Date.now()) {
  const [flags, flagRows, runs, usage, audit] = await Promise.all([
    readFlags(db),
    db.from("feature_flags").select("key,enabled,note,updated_at"),
    db.from("wallet_sync_runs").select("run_started_at,duration_ms,error_count,trades_inserted,metadata").gte("run_started_at", new Date(now - 24 * 3_600_000).toISOString()).limit(400),
    db.rpc("ops_table_usage"),
    db.from("operations_audit_log").select("action,details,at").in("action", ["flag_changed", "emergency_stop", "reprocess_run", "limits_changed", "real_order"]).order("at", { ascending: false }).limit(15),
  ]);
  const { REAL_TRADING_ENABLED } = await import("./engine/copytrade");
  return {
    flags, notes: Object.fromEntries((flagRows.data ?? []).map((r: any) => [r.key, { note: r.note, updatedAt: r.updated_at }])),
    realTrading: { codeEnabled: REAL_TRADING_ENABLED, flag: flags.real_trading },
    telegram: !!(process.env["TELEGRAM_BOT_TOKEN"]?.trim() && process.env["TELEGRAM_CHAT_ID"]?.trim()),
    collector24h: summarizeRuns(runs.data ?? []),
    tables: (usage.data ?? []).map((t: any) => ({ name: t.table_name, bytes: Number(t.total_bytes), rows: Number(t.est_rows) })),
    audit: audit.data ?? [],
    gaps: [runs.error, usage.error, audit.error].filter(Boolean).map((e: any) => e.message as string),
  };
}
