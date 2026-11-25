import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { selectRotatingWalletMarkets } from "@/lib/polymarket/wallet-market-rotation";

type WalletMode = "full" | "incremental";
type Readiness = { privateReads: boolean; storage: boolean };
type PreflightDb = SupabaseClient<
  Database & {
    public: {
      Functions: {
        wallet_incremental_preflight: { Args: Record<never, never>; Returns: Readiness };
      };
    };
  }
>;

const incrementalEnabled = () => process.env.WALLET_INCREMENTAL_ENABLED === "true";
const autoDiscoverEnabled = () =>
  process.env.WALLET_INCREMENTAL_AUTO_DISCOVERY === "true";
const configuredConditions = () =>
  (process.env.WALLET_INCREMENTAL_CONDITIONS ?? "").trim().length > 0;

function incrementalConditions(): string[] {
  const conditions = (process.env.WALLET_INCREMENTAL_CONDITIONS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase());
  if (conditions.length > 5 || conditions.some((id) => !/^0x[0-9a-f]{64}$/.test(id))) return [];
  return [...new Set(conditions)].sort();
}

/** Auto-discovery is opt-in and never trusts an unverified condition ID. */
async function resolveIncrementalConditions(): Promise<string[]> {
  const staticConditions = incrementalConditions();
  // A configured but invalid allowlist must fail closed, not silently switch modes.
  if (configuredConditions() || !autoDiscoverEnabled()) return staticConditions;
  const { loadActiveCs2Markets } = await import("@/lib/wallet-sync.server");
  const { games, errors } = await loadActiveCs2Markets(7, Date.now() + 5_000);
  if (errors.length) throw new Error("incremental_market_discovery_failed");
  return selectRotatingWalletMarkets(games, Date.now());
}

async function databaseBlocker() {
  try {
    const db = supabaseAdmin as unknown as PreflightDb;
    const { data, error } = await db
      .rpc("wallet_incremental_preflight")
      .abortSignal(AbortSignal.timeout(2_000));
    if (error?.code === "PGRST202") return "wallet_migration_0183_missing";
    if (error || !data) return "wallet_database_check_failed";
    if (data.privateReads !== true) return "wallet_private_reads_unverified";
    if (data.storage !== true) return "wallet_checkpoint_storage_unverified";
    return null;
  } catch {
    return "wallet_database_check_failed";
  }
}

export async function walletCollectionPreflight() {
  const blocker = await databaseBlocker();
  const enabled = incrementalEnabled();
  const configured = incrementalConditions().length > 0 || (!configuredConditions() && autoDiscoverEnabled());
  const reason =
    blocker ??
    (!enabled ? "incremental_disabled" : !configured ? "incremental_conditions_missing" : null);
  return Response.json(
    {
      status: reason ? "blocked" : "ready",
      reason,
      incrementalEnabled: enabled,
      conditionsConfigured: configured,
    },
    { status: reason ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function walletCollectionBlocker(
  mode: WalletMode,
  conditions = incrementalConditions(),
) {
  if (mode === "incremental") {
    if (!incrementalEnabled()) return "incremental_disabled";
    if (!conditions.length) return "incremental_conditions_missing";
  } else if (incrementalEnabled()) {
    return "legacy_collection_disabled_during_incremental";
  }
  return databaseBlocker();
}

export async function handleWalletCollection(
  mode: WalletMode,
  waitUntil?: ((work: Promise<unknown>) => void) | null,
) {
  let conditions: string[];
  try {
    conditions = mode === "incremental" ? await resolveIncrementalConditions() : [];
  } catch {
    return Response.json(
      { status: "error", reason: "incremental_market_discovery_failed" },
      { status: 503 },
    );
  }
  const reason = await walletCollectionBlocker(mode, conditions);
  if (reason) return Response.json({ status: "error", reason }, { status: 503 });

  const collect = async () => {
    if (mode === "incremental") {
      const { runWalletIncrementalCloud } = await import("@/lib/wallet-incremental-cloud.server");
      const result = await runWalletIncrementalCloud(supabaseAdmin, conditions);
      // Reconcile stored market identities only after a confirmed collector pass.
      // A missing Gamma response / unmatched match MUST NOT block the wallet
      // checkpoint or convert an ingested fill into a failed collection.
      if (result.status !== "error" && result.status !== "deferred") {
        try {
          const { syncVerifiedObservedWalletMarketLinks } =
            await import("@/lib/terminal-observed-market-link.server");
          await syncVerifiedObservedWalletMarketLinks(supabaseAdmin);
        } catch {
          console.warn("Wallet market link reconciliation unavailable; collection retained.");
        }
        // Map / totals / handicap markets of the same Polymarket event (dona 2026-11-24).
        try {
          const { linkEventSiblings } = await import("@/lib/event-sibling-links.server");
          const { sharedCached } = await import("@/lib/shared-cache.server");
          await sharedCached("event-siblings-run-v1", { ttlMs: 5 * 60_000 }, () => linkEventSiblings(supabaseAdmin));
        } catch {
          console.warn("Event sibling market linking unavailable; collection retained.");
        }
        // Real copytrade (dona 2026-11-23): only when both switches are on and the wallet secret exists;
        // a failure here never affects the collection.
        try {
          const { runRealCopytrade } = await import("@/lib/trading.server");
          await runRealCopytrade(supabaseAdmin);
        } catch {
          console.warn("Real copytrade pass unavailable; collection retained.");
        }
        try {
          const { detectWalletMatchEvents } = await import("@/lib/integrity-monitor.server");
          await detectWalletMatchEvents(supabaseAdmin);
        } catch {
          console.warn("Suspicious wallet entry/exit detection unavailable; collection retained.");
        }
        try {
          const { sendTelegramAlerts } = await import("@/lib/alerts.server");
          await sendTelegramAlerts(supabaseAdmin);
        } catch {
          console.warn("External alert channel unavailable; collection retained.");
        }
        // Live updates of the bot picks during the match (owner 2026-11-25): series start and each map end.
        try {
          const { sendLiveBotUpdates } = await import("@/lib/chart-jobs.server");
          await sendLiveBotUpdates(supabaseAdmin);
        } catch {
          console.warn("Live bot updates unavailable; collection retained.");
        }
        // The bot's live reasoning and calls on each match (owner 2026-11-25, bot-brain-v1).
        try {
          const { runBotBrain } = await import("@/lib/bot-brain.server");
          await runBotBrain(supabaseAdmin);
        } catch {
          console.warn("Bot brain unavailable; collection retained.");
        }
        // Daily report at midnight, Brasília (owner 2026-11-25); does nothing at any other hour.
        try {
          const { sendDailyTelegramReport } = await import("@/lib/alerts.server");
          await sendDailyTelegramReport(supabaseAdmin);
        } catch {
          console.warn("Daily Telegram report unavailable; collection retained.");
        }
      }
      return result;
    }
    const { runWalletSync } = await import("@/lib/wallet-sync.server");
    return runWalletSync("full");
  };

  if (waitUntil) {
    waitUntil(
      collect().then(
        (result) => {
          if (result.status === "error") console.error("Falha na coleta de carteiras", mode);
        },
        () => console.error("Falha no executor de coleta de carteiras"),
      ),
    );
    return Response.json({ status: "accepted", mode }, { status: 202 });
  }
  try {
    const result = await collect();
    return Response.json(result, {
      status: result.status === "error" ? 502 : result.status === "deferred" ? 503 : 200,
    });
  } catch {
    return Response.json({ status: "error", reason: "wallet_collect_failed" }, { status: 502 });
  }
}
