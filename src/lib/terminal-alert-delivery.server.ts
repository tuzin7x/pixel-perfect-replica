import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { uniqueConditionLinks, conditionKey } from "./terminal-market-links";
import {
  qualifyTerminalNotice,
  terminalWalletNotification,
  TERMINAL_NOTICE_WINDOW_MS,
} from "./terminal-alert-notifications";

type Db = SupabaseClient<Database>;
const MAX_ALERTS = 100;
const MAX_ADMINS = 20;

/** Called by the existing managed wallet collector, never by the browser.
 * Disabled by default until the owner approves delivery in production.
 * Re-running the job is safe because notifications have UNIQUE(user_id,dedupe_key).
 */
export async function deliverTerminalWalletNotifications(
  db: Db,
  now = Date.now(),
  signal?: AbortSignal,
): Promise<{ status: "disabled" | "idle" | "limited" | "queued"; eligible: number; queued: number }> {
  const idle = (status: "disabled" | "idle" | "limited") => ({ status, eligible: 0, queued: 0 });
  if (process.env.TERMINAL_WALLET_NOTIFICATIONS_ENABLED !== "true") return idle("disabled");
  if (!Number.isFinite(now) || now <= 0) throw new Error("terminal_notice_invalid_clock");

  const recent = await db.from("trade_anomalies")
    .select("id,condition_id,wallet_id,score,detected_at,details")
    .eq("resolved", false)
    .gte("detected_at", new Date(now - TERMINAL_NOTICE_WINDOW_MS).toISOString())
    .lte("detected_at", new Date(now).toISOString())
    .order("detected_at", { ascending: false })
    .limit(MAX_ALERTS + 1)
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (recent.error) throw new Error("terminal_notice_anomalies_unavailable");
  if ((recent.data?.length ?? 0) > MAX_ALERTS) return idle("limited");

  const candidates = (recent.data ?? [])
    .map((row) => qualifyTerminalNotice(row, now))
    .filter((row): row is NonNullable<typeof row> => row !== null);
  if (!candidates.length) return idle("idle");

  const conditions = [...new Set(candidates.map((a) => a.conditionId))];
  const claims = await db.from("match_market_links")
    .select("condition_id,match_id,market_name")
    .in("condition_id", conditions)
    .limit(MAX_ALERTS * 3 + 1)
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (claims.error) throw new Error("terminal_notice_links_unavailable");
  if ((claims.data?.length ?? 0) > MAX_ALERTS * 3) return idle("limited");

  const links = claims.data ?? [];
  const owners = uniqueConditionLinks(links);
  const matchIds = [...new Set([...owners.values()].filter((id): id is string => !!id))];
  if (!matchIds.length) return idle("idle");
  const matches = await db.from("matches")
    .select("id,status")
    .in("id", matchIds)
    .in("status", ["live", "upcoming"])
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (matches.error) throw new Error("terminal_notice_match_status_unavailable");
  const active = new Set((matches.data ?? []).map((m) => m.id));

  const confirmed = candidates.filter((candidate) => {
    const id = owners.get(candidate.conditionId);
    return id != null && active.has(id);
  });
  if (!confirmed.length) return idle("idle");

  const walletIds = [...new Set(confirmed.map((a) => a.walletId))];
  const wallets = await db.from("wallet_addresses")
    .select("id,address,alias")
    .in("id", walletIds)
    .limit(MAX_ALERTS)
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (wallets.error) throw new Error("terminal_notice_wallet_identity_unavailable");
  const byWallet = new Map((wallets.data ?? []).map((w) => [w.id, w] as const));

  const roles = await db.from("user_roles")
    .select("user_id")
    .eq("role", "admin")
    .limit(MAX_ADMINS + 1)
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (roles.error) throw new Error("terminal_notice_admins_unavailable");
  if ((roles.data?.length ?? 0) > MAX_ADMINS) return idle("limited");
  const admins = [...new Set((roles.data ?? []).map((r) => r.user_id))];
  if (!admins.length) return idle("idle");
  const profiles = await db.from("profiles")
    .select("id")
    .in("id", admins)
    .limit(MAX_ADMINS)
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (profiles.error) throw new Error("terminal_notice_recipients_unavailable");

  const notices = confirmed.flatMap((notice) => {
    const wallet = byWallet.get(notice.walletId);
    if (!wallet || !/^0x[0-9a-f]{40}$/i.test(wallet.address)) return [];
    const name = links.find((l) =>
      conditionKey(l.condition_id) === notice.conditionId &&
      l.match_id === owners.get(notice.conditionId),
    )?.market_name;
    return [terminalWalletNotification(
      notice,
      wallet,
      typeof name === "string" && name.trim() ? name.trim() : "CS2",
    )];
  });
  if (!notices.length) return idle("idle");
  const rows = (profiles.data ?? []).flatMap((profile) =>
    notices.map((notice) => ({ user_id: profile.id, ...notice })),
  );
  if (!rows.length) return idle("idle");

  const saved = await db.from("notifications")
    .upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true })
    .abortSignal(signal ?? AbortSignal.timeout(3_000));
  if (saved.error) throw new Error("terminal_notice_delivery_unavailable");
  // Queued = write attempts, not actual delivered browser/system notifications.
  return { status: "queued", eligible: notices.length, queued: rows.length };
}
