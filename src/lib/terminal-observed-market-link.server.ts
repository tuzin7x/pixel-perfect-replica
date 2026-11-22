import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  verifyObservedMarketLinks,
  type ObservedMarketFixture,
} from "@/features/terminal/lib/terminal-observed-market-link";

type Db = SupabaseClient<Database>;
const CONDITION = /^0x[0-9a-f]{64}$/;
const PAGE_SIZE = 300;
const RECENT_SIZE = 200;
const MAX_SLICES = 32;
const MAX_CONDITIONS = 60;
const MAX_FIXTURES = 2500;
const MAX_MARKETS = 200;

/** Run AFTER a successful collector pass. The collector's checkpoint must not
 * depend on Gamma or fixture linking availability. The rotating slice backfills
 * older wallet trades; the recent slice captures new markets promptly.
 *
 * Every inserted link has unambiguous exact-condition Gamma evidence, a single
 * fixture with both teams matched, correct BO format and start within 15m.
 * No name-only guesses, and no modification to immutable wallet trades.
 */
export async function syncVerifiedObservedWalletMarketLinks(db: Db, now = Date.now()) {
  const select = (start: number, end: number) => db.from("wallet_trades")
    .select("condition_id")
    .order("received_at", { ascending: false })
    .range(start, end);
  const slot = Math.floor(now / 300_000) % MAX_SLICES;
  const [recent, archive] = await Promise.all([
    select(0, RECENT_SIZE - 1),
    select(slot * PAGE_SIZE, (slot + 1) * PAGE_SIZE - 1),
  ]);
  if (recent.error || archive.error) throw new Error("wallet_link_trade_index_unavailable");
  if ((recent.data?.length ?? 0) > RECENT_SIZE || (archive.data?.length ?? 0) > PAGE_SIZE)
    throw new Error("wallet_link_trade_index_truncated");
  const conditions = [...new Set(
    [...(recent.data ?? []), ...(archive.data ?? [])]
      .map(row => typeof row.condition_id === "string" ? row.condition_id.toLowerCase() : "")
      .filter(id => CONDITION.test(id)),
  )].slice(0, MAX_CONDITIONS);
  if (!conditions.length) return { checked: 0, verified: 0, linked: 0, unresolved: 0, conflicts: 0 };
  const saved = await db.from("match_market_links")
    .select("condition_id,match_id").in("condition_id", conditions).limit(301);
  if (saved.error || !saved.data || saved.data.length > 300)
    throw new Error("wallet_link_saved_claims_unavailable");
  const existing = new Map<string, string | null>();
  for (const row of saved.data) {
    const condition = row.condition_id.toLowerCase();
    const previous = existing.get(condition);
    existing.set(condition, previous === undefined || previous === row.match_id ? row.match_id : null);
  }
  const unsaved = conditions.filter(id => !existing.has(id));
  if (!unsaved.length) return { checked: conditions.length, verified: 0, linked: 0, unresolved: 0, conflicts: 0 };
  const raw: unknown[] = [];
  for (let i = 0; i < unsaved.length; i += 20) {
    const params = new URLSearchParams({ closed: "any", limit: "100" });
    for (const condition of unsaved.slice(i, i + 20))
      params.append("condition_ids", condition);
    const url = `https://gamma-api.polymarket.com/markets?${params}`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error("wallet_link_gamma_unavailable");
    const data: unknown = await response.json();
    if (!Array.isArray(data) || data.length > 100) throw new Error("wallet_link_gamma_invalid");
    raw.push(...data);
    if (raw.length > MAX_MARKETS) throw new Error("wallet_link_gamma_scope_exceeded");
  }
  const dates = raw.flatMap(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return [];
    const item = row as Record<string, unknown>;
    const parsed = typeof item.gameStartTime === "string"
      ? Date.parse(item.gameStartTime) : NaN;
    return Number.isFinite(parsed) ? [parsed] : [];
  });
  if (!dates.length) return {
    checked: conditions.length, verified: 0, linked: 0, unresolved: unsaved.length, conflicts: 0,
  };
  const start = new Date(Math.min(...dates) - 15 * 60_000).toISOString();
  const end = new Date(Math.max(...dates) + 15 * 60_000).toISOString();
  const fixtureRows = await db.from("matches")
    .select("id,status,scheduled_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .gte("scheduled_at", start).lte("scheduled_at", end).limit(MAX_FIXTURES + 1);
  if (fixtureRows.error || !fixtureRows.data || fixtureRows.data.length > MAX_FIXTURES)
    throw new Error("wallet_link_fixture_window_unavailable");
  const fixtures: ObservedMarketFixture[] = fixtureRows.data.map(row => ({
    id: row.id, status: row.status, scheduledAt: row.scheduled_at ?? "",
    format: row.format ?? "", team1Name: row.team1?.name ?? "",
    team2Name: row.team2?.name ?? "",
  }));
  const report = verifyObservedMarketLinks(raw, fixtures, unsaved);
  const insert = report.links.map(({ condition_id, match_id, outcome_0_condition,
    outcome_1_condition, market_name }) => ({
    condition_id, match_id, outcome_0_condition,
    outcome_1_condition, market_name,
  }));
  // The unique lower(condition_id) index on live DB prevents a simultaneous
  // different-fixture claim even when two jobs overlap.
  if (insert.length) {
    const write = await db.from("match_market_links").upsert(insert, {
      onConflict: "match_id,condition_id", ignoreDuplicates: true,
    });
    if (write.error) throw new Error("wallet_link_write_failed");
  }
  return {
    checked: conditions.length, verified: report.links.length, linked: insert.length,
    unresolved: report.unmatchedConditions.length + report.unsupportedConditions.length,
    conflicts: report.ambiguousConditions.length,
  };
}
