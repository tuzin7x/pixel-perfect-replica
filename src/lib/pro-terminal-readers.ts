import { conditionKey, uniqueConditionLinks, type ConditionLink } from "./terminal-market-links";
import { anomalyMatchId } from "@/features/terminal/lib/terminal-anomalies";
/**
 * Reads for the Pro Terminal V2
 * Wallet tracking, anomaly radar, and market flow data
 *
 * NOTE: These tables are created by migration 0180_wallet_tracking.sql
 * If the database types don't include them, we define them locally.
 */
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Db = SupabaseClient<Database>;

// Local type definitions for wallet tracking tables (migration 0180)
export type WalletAddressRow = {
  id: string;
  address: string;
  alias?: string;
  source: "manual" | "automatic" | "discovered";
  first_observed_at: string;
  last_activity_at: string | null;
  is_watched: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  analytics?: WalletAnalyticsRow;
  anomaly_score?: number;
};

export type WalletTradeRow = {
  id: string;
  wallet_id: string;
  condition_id: string;
  transaction_hash: string;
  side: "BUY" | "SELL";
  outcome: string;
  outcome_index: number;
  size: number;
  price: number;
  value_usd: number;
  timestamp: string;
  received_at: string;
  observed_latency_ms?: number;
  fee?: string;
  token_id?: string;
  block_number?: number;
  log_index?: number;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type WalletPositionRow = {
  id: string;
  wallet_id: string;
  condition_id: string;
  token_id: string;
  outcome: string;
  outcome_index: number;
  size: number;
  avg_price?: number;
  entry_size?: number;
  entry_price?: number;
  realized_pnl?: number;
  unrealized_pnl?: number;
  first_trade_at: string;
  last_update_at: string;
  position_status: "open" | "closed" | "partial";
  created_at: string;
};

export type WalletAnalyticsRow = {
  id?: string;
  wallet_id: string;
  total_trades: number;
  total_buys: number;
  total_sells: number;
  total_buy_volume: number;
  total_sell_volume: number;
  realized_pnl: number;
  unrealized_pnl?: number;
  win_rate: number;
  avg_return?: number;
  sharpe_ratio?: number;
  max_drawdown?: number;
  last_calculated_at: string;
  calculated_for_market?: string;
  created_at?: string;
};

export type TradeAnomalyRow = {
  id: string;
  wallet_id: string;
  match_id: string;
  condition_id: string;
  anomaly_type:
    | "large_trade"
    | "repeated_activity"
    | "position_change"
    | "price_deviation"
    | "timing_suspicion";
  score: number;
  details: Record<string, unknown>;
  detected_at: string;
  resolved: boolean;
  resolved_at?: string;
  created_at: string;
};

export type MatchAnomalyScoreRow = {
  id: string;
  match_id: string;
  score: number;
  anomaly_types: string[];
  trade_count: number;
  wallet_count: number;
  data_quality: number;
  calculated_at: string;
  created_at: string;
  match?: {
    match_id: string;
    team1_id: string;
    team2_id: string;
    team1_name?: string;
    team2_name?: string;
    tournament_name?: string;
  };
};

export const WALLET_ADDRESS_SELECT = "*";
export const WALLET_TRADES_SELECT = "*";
export const WALLET_ANALYTICS_SELECT = "*";

const MATCH_RELATIONS = `
  team1:teams!matches_team1_id_fkey(id,name),
  team2:teams!matches_team2_id_fkey(id,name),
  tournaments:tournaments(name,tier,is_lan)`;
const WALLET_RELATION = "wallet:wallet_addresses(*,analytics:wallet_analytics(*))";
// 2026-11-23: the wider collector (10 markets per round) passed 11 600 fills in 24 h; 10 000 made the wallet
// list fail. Pages of 1 000 (the PostgREST row cap) keep the round trips low.
const AGGREGATE_PAGE_SIZE = 1_000;
const MAX_AGGREGATE_ROWS = 40_000;

function abortable(query: any, signal?: AbortSignal) {
  return signal ? query.abortSignal(signal) : query;
}

/** Complete bounded reads for sums/counts. A server row cap must not silently turn a total into a sample. */
async function aggregateRows(query: () => any, signal?: AbortSignal): Promise<any[]> {
  const rows: any[] = [];
  let cursor: string | null = null;
  for (;;) {
    let q = query()
      .order("id", { ascending: true })
      .limit(Math.min(AGGREGATE_PAGE_SIZE, MAX_AGGREGATE_ROWS + 1 - rows.length));
    if (cursor) q = q.gt("id", cursor);
    const { data, error } = await abortable(q, signal);
    if (error) throw error;
    const page: any[] = data ?? [];
    if (!page.length) return rows;
    const last = page[page.length - 1]?.id;
    if (typeof last !== "string" || !last || (cursor !== null && last <= cursor))
      throw new Error("Falha ao percorrer os dados do terminal: cursor sem avanço.");
    rows.push(...page);
    if (rows.length > MAX_AGGREGATE_ROWS)
      throw new Error(
        "O volume excede o limite de leitura do terminal; os totais não foram calculados parcialmente.",
      );
    cursor = last;
  }
}

/** wallet_analytics is one-to-many in 0180; only a global row can represent the wallet's totals. */
function latestGlobalAnalytics(raw: unknown): WalletAnalyticsRow | undefined {
  const rows = (
    Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : []
  ) as WalletAnalyticsRow[];
  return rows
    .filter((r) => r && r.calculated_for_market == null)
    .sort(
      (a, b) =>
        (Date.parse(b.last_calculated_at || b.created_at || "") || 0) -
        (Date.parse(a.last_calculated_at || a.created_at || "") || 0),
    )[0];
}
function walletWithAnalytics(row: any): any {
  return row ? { ...row, analytics: latestGlobalAnalytics(row.analytics) } : row;
}
function tradeWithWallet(row: any): any {
  return { ...row, wallet: walletWithAnalytics(row.wallet) };
}
function normalizedMatch(row: any): any {
  if (!row) return null;
  return {
    ...row,
    match_id: row.id,
    team1_name: row.team1?.name ?? "",
    team2_name: row.team2?.name ?? "",
    tournament_name: row.tournaments?.name ?? "",
  };
}
function walletQuery(db: Db) {
  return (db.from("wallet_addresses") as any)
    .select("*,analytics:wallet_analytics(*),latestTrades:wallet_trades(timestamp)")
    .is("analytics.calculated_for_market", null)
    .order("last_calculated_at", { referencedTable: "analytics", ascending: false })
    .limit(1, { referencedTable: "analytics" })
    .order("timestamp", { referencedTable: "latestTrades", ascending: false })
    .limit(1, { referencedTable: "latestTrades" })
    .order("last_activity_at", { ascending: false })
    .limit(100);
}

const FLOW_TRADE_FIELDS =
  "id,wallet_id,condition_id,transaction_hash,token_id,side,size,price,value_usd,timestamp,outcome_index,outcome,received_at,created_at";

export async function readRecentWalletTrades(db: Db, signal?: AbortSignal) {
  const now = Date.now();
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  return aggregateRows(
    () =>
      db
        .from("wallet_trades")
        .select(FLOW_TRADE_FIELDS)
        .gte("timestamp", since)
        .lte("timestamp", new Date(now).toISOString()),
    signal,
  );
}

/** The same complete-or-error paging budget applies to the on-demand stored history. */
export function readFullTerminalTrades(db: Db, asOf: string, signal?: AbortSignal) {
  return aggregateRows(
    () => db.from("wallet_trades").select(FLOW_TRADE_FIELDS).lte("timestamp", asOf),
    signal,
  );
}

/** Operational logs are service-role-only: browser callers must use an authorized server reader. */
export async function readLatestWalletSyncRuns(db: Db, signal?: AbortSignal) {
  const { data, error } = await abortable(
    db.from("wallet_sync_runs").select("*").order("created_at", { ascending: false }).limit(1),
    signal,
  );
  if (error) throw error;
  return data ?? [];
}

export async function readUnresolvedWalletAnomalies(db: Db, signal?: AbortSignal) {
  return aggregateRows(
    () => db.from("trade_anomalies").select("id,wallet_id,score").eq("resolved", false),
    signal,
  );
}

export async function readTrackedWallets(
  db: Db,
  signal?: AbortSignal,
): Promise<WalletAddressRow[]> {
  // A top-100 registration cap hid qualifying wallets before USD filtering.
  // Page the catalog completely under the existing complete-or-error budget.
  const data = await aggregateRows(() => (db.from("wallet_addresses") as any)
    .select("*,analytics:wallet_analytics(*),latestTrades:wallet_trades(timestamp)")
    .is("analytics.calculated_for_market", null)
    .order("last_calculated_at", { referencedTable: "analytics", ascending: false })
    .limit(1, { referencedTable: "analytics" })
    .order("timestamp", { referencedTable: "latestTrades", ascending: false })
    .limit(1, { referencedTable: "latestTrades" }), signal);
  return data.map((row: any) => ({
    ...walletWithAnalytics(row),
    last_activity_at: row.latestTrades?.[0]?.timestamp ?? null,
  }));
}

/** Explicit watchlist, independent of discovery/manual provenance. */
export async function readWatchedWallets(
  db: Db,
  signal?: AbortSignal,
): Promise<WalletAddressRow[]> {
  const { data, error } = await abortable(walletQuery(db).eq("is_watched", true), signal);
  if (error) throw error;
  return (data ?? []).map((row: any) => ({
    ...walletWithAnalytics(row),
    last_activity_at: row.latestTrades?.[0]?.timestamp ?? null,
  }));
}

export async function readWalletDetail(db: Db, address: string, signal?: AbortSignal) {
  const { data: wallet, error: walletError } = await abortable(
    db
      .from("wallet_addresses")
      .select("*")
      .eq("address", address.trim().toLowerCase())
      .maybeSingle(),
    signal,
  );
  if (walletError) throw walletError;
  if (!wallet) return { wallet: null, trades: [], openPositions: [] };
  const [trades, positions, analytics] = await Promise.all([
    readWalletTrades(db, wallet.id, 100, signal),
    abortable(
      db
        .from("wallet_positions")
        .select("*")
        .eq("wallet_id", wallet.id)
        .in("position_status", ["open", "partial"])
        .order("last_update_at", { ascending: false })
        .limit(100),
      signal,
    ),
    abortable(
      db
        .from("wallet_analytics")
        .select("*")
        .eq("wallet_id", wallet.id)
        .is("calculated_for_market", null)
        .order("last_calculated_at", { ascending: false })
        .limit(1),
      signal,
    ),
  ]);
  if (positions.error) throw positions.error;
  if (analytics.error) throw analytics.error;
  return {
    wallet: {
      ...wallet,
      last_activity_at: trades[0]?.timestamp ?? null,
      analytics: latestGlobalAnalytics(analytics.data),
    },
    trades,
    openPositions: positions.data ?? [],
  };
}

export async function readMatchAnomalies(
  db: Db,
  matchId: string,
  signal?: AbortSignal,
  conditions: string[] = [],
): Promise<TradeAnomalyRow[]> {
  let q: any = db
    .from("trade_anomalies")
    .select(`*,${WALLET_RELATION}`)
    .eq("resolved", false)
    .order("score", { ascending: false })
    .limit(100);
  if (matchId) {
    const ids = conditions.filter((cid) => /^0x[0-9a-f]{64}$/i.test(cid)).slice(0, 10);
    q =
      ids.length && /^[0-9a-f-]{36}$/i.test(matchId)
        ? q.or(
            `match_id.eq.${matchId},${ids.map((id) => `and(match_id.is.null,condition_id.ilike.${id})`).join(",")}`,
          )
        : q.eq("match_id", matchId);
  }
  const { data, error } = await abortable(q, signal);
  if (error) throw error;
  return (data ?? []).map(tradeWithWallet);
}

export async function readAnomalyRanking(db: Db, limit = 20, signal?: AbortSignal): Promise<any[]> {
  const boundedLimit = Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.trunc(limit) : 20));
  const { data: scores, error } = await abortable(
    db
      .from("match_anomaly_scores")
      .select("*")
      .order("score", { ascending: false })
      .limit(boundedLimit),
    signal,
  );
  if (error) throw error;
  if (!scores?.length) return [];
  const ids = [...new Set<string>(scores.map((s: any) => s.match_id as string))];
  const { data: matches, error: matchesError } = await abortable(
    db
      .from("matches")
      .select(`id,team1_id,team2_id,format,status,scheduled_at,${MATCH_RELATIONS}`)
      .in("id", ids),
    signal,
  );
  if (matchesError) throw matchesError;
  const byId = new Map((matches ?? []).map((m: any) => [m.id, normalizedMatch(m)]));
  return scores.map((score: any) => ({
    ...score,
    match: byId.get(score.match_id) ?? {
      match_id: score.match_id,
      team1_name: "",
      team2_name: "",
      tournament_name: "",
    },
  }));
}

export async function readMatches(
  db: Db,
  statusFilter?: "live" | "upcoming" | "finished",
  signal?: AbortSignal,
): Promise<any[]> {
  let q: any = db
    .from("matches")
    .select(
      `id,tournament_id,team1_id,team2_id,scheduled_at,format,status,
    team1_score,team2_score,winner_team_id,${MATCH_RELATIONS},marketLinks:match_market_links(condition_id)`,
    )
    .order("scheduled_at", { ascending: statusFilter === "upcoming" || statusFilter === "live" })
    .limit(100);
  if (statusFilter) q = q.eq("status", statusFilter);
  const { data, error } = await abortable(q, signal);
  if (error) throw error;
  return (data ?? []).map(normalizedMatch);
}

export async function readMatchDetail(db: Db, matchId: string, signal?: AbortSignal) {
  const [match, marketLinks, anomalyScore] = await Promise.all([
    abortable(
      db.from("matches").select(`*,${MATCH_RELATIONS}`).eq("id", matchId).maybeSingle(),
      signal,
    ),
    abortable(db.from("match_market_links").select("*").eq("match_id", matchId), signal),
    abortable(
      db.from("match_anomaly_scores").select("*").eq("match_id", matchId).maybeSingle(),
      signal,
    ),
  ]);
  for (const result of [match, marketLinks, anomalyScore]) if (result.error) throw result.error;
  const rows = (marketLinks.data ?? []) as ConditionLink[];
  const owners = uniqueConditionLinks(
    await readConditionClaims(
      db,
      rows.map((link) => link.condition_id),
      signal,
    ),
  );
  return {
    match: normalizedMatch(match.data),
    marketLinks: rows.filter((link) => owners.get(conditionKey(link.condition_id)) === matchId),
    anomalyScore: anomalyScore.data ?? null,
  };
}

export async function readMatchTrades(
  db: Db,
  conditionId: string,
  limit = 200,
  signal?: AbortSignal,
) {
  const candidate = db.from("wallet_trades").select(`*,${WALLET_RELATION}`);
  const condition = conditionKey(conditionId);
  const query = /^0x[0-9a-f]{64}$/.test(condition)
    ? candidate.ilike("condition_id", condition)
    : candidate.eq("condition_id", condition);
  const { data, error } = await abortable(
    query
      .order("timestamp", { ascending: false })
      .limit(Math.max(1, Math.min(1000, Number.isFinite(limit) ? Math.trunc(limit) : 200))),
    signal,
  );
  if (error) throw error;
  return (data ?? []).map(tradeWithWallet);
}

function tradeNotional(t: any): number {
  const stored = t.value_usd == null ? NaN : Number(t.value_usd);
  if (Number.isFinite(stored) && stored >= 0) return stored;
  const size = t.size == null || t.size === "" ? NaN : Number(t.size),
    price = t.price == null || t.price === "" ? NaN : Number(t.price);
  if (!Number.isFinite(size) || !Number.isFinite(price) || size < 0 || price < 0)
    throw new Error("Negociação com volume inválido; o total não foi calculado parcialmente.");
  return size * price;
}

export async function readMarketFlow(
  db: Db,
  conditionId: string,
  signal?: AbortSignal,
): Promise<{
  buyVolume: number;
  sellVolume: number;
  netFlow: number;
  match?: {
    id: string;
    team1?: { id: string; name?: string };
    team2?: { id: string; name?: string };
    tournament?: { name?: string };
  } | null;
  dataQuality?: number | null;
}> {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const condition = conditionKey(conditionId);
  const trades = await aggregateRows(() => {
    const query = db
      .from("wallet_trades")
      .select("id,side,size,price,value_usd,timestamp")
      .gte("timestamp", since);
    return /^0x[0-9a-f]{64}$/.test(condition)
      ? query.ilike("condition_id", condition)
      : query.eq("condition_id", condition);
  }, signal);
  const links = await linkedMatches(db, [condition], signal);
  let buyVolume = 0,
    sellVolume = 0;
  for (const t of trades) {
    if (t.side === "BUY") buyVolume += tradeNotional(t);
    else if (t.side === "SELL") sellVolume += tradeNotional(t);
  }
  const match = links.get(condition) ?? null;
  return {
    buyVolume,
    sellVolume,
    netFlow: buyVolume - sellVolume,
    match: match ? { ...match, tournament: match.tournaments ?? null } : null,
    dataQuality: null,
  };
}

/** wallet_trades has no matches FK in 0180: identity goes through its condition link. */
async function linkedMatches(db: Db, conditions: string[], signal?: AbortSignal) {
  const owners = uniqueConditionLinks(await readConditionClaims(db, conditions, signal));
  const ids = [...owners.values()].filter((id): id is string => id !== null);
  const matches = await readTerminalMatchNames(db, ids, signal);
  const byId = new Map(matches.map((match) => [match.id, match]));
  return new Map(
    [...owners].flatMap(([condition, id]) => {
      const match = byId.get(id);
      return match ? [[condition, match] as const] : [];
    }),
  );
}

export async function readWalletTrades(
  db: Db,
  walletId: string,
  limit = 100,
  signal?: AbortSignal,
) {
  const { data, error } = await abortable(
    db
      .from("wallet_trades")
      .select("*")
      .eq("wallet_id", walletId)
      .order("timestamp", { ascending: false })
      .limit(Math.max(1, Math.min(1000, Number.isFinite(limit) ? Math.trunc(limit) : 100))),
    signal,
  );
  if (error) throw error;
  const trades = (data ?? []) as Database["public"]["Tables"]["wallet_trades"]["Row"][];
  if (!trades.length) return [];
  const links = await linkedMatches(
    db,
    trades.map((trade) => trade.condition_id),
    signal,
  );
  return trades.map((trade) => ({
    ...trade,
    match: links.get(conditionKey(trade.condition_id)) ?? null,
  }));
}

/**
 * Calcula o score de anomalia (0-100) baseado em volume, timing e concentração.
 * R29: Evidence coverage is per fixture
 *
 * @param params - Parâmetros para cálculo
 * @returns Score de anomalia (0-100)
 */
export function calculateAnomalyScore(params: {
  tradeCount: number; // Número total de trades
  uniqueWallets: number; // Número de carteiras únicas
  totalVolume: number; // Volume total (em USD ou unidades)
  avgTradeSize: number; // Tamanho médio de trade
  firstTradeAt: string; // Timestamp do primeiro trade
  lastTradeAt: string; // Timestamp do último trade
  conditionVolume?: number; // Volume total do mercado (opcional)
}): number {
  const {
    tradeCount,
    uniqueWallets,
    totalVolume,
    avgTradeSize,
    firstTradeAt,
    lastTradeAt,
    conditionVolume,
  } = params;

  // Retorna 0 se não há dados suficientes
  if (tradeCount < 2 || uniqueWallets < 1) {
    return 0;
  }

  // Calcula métricas
  const tradesPerWallet = tradeCount / Math.max(uniqueWallets, 1);
  const timeWindowHours =
    (new Date(lastTradeAt).getTime() - new Date(firstTradeAt).getTime()) / (1000 * 60 * 60);
  const tradesPerHour = timeWindowHours > 0 ? tradeCount / timeWindowHours : tradeCount;

  // Componentes do score (pesos ajustáveis)
  let volumeScore = 0;
  let concentrationScore = 0;
  let timingScore = 0;

  // Volume Score: trades acima do esperado para o mercado
  if (conditionVolume && conditionVolume > 0) {
    const tradeShare = totalVolume / conditionVolume;
    // Acima de 5% do volume do mercado é suspeito
    volumeScore = Math.min(tradeShare * 200, 40);
  } else {
    // Se não temos volume do mercado, usa avgTradeSize como proxy
    if (avgTradeSize > 100) {
      // ajustar threshold conforme o mercado
      volumeScore = Math.min(avgTradeSize / 5, 25);
    }
  }

  // Concentration Score: muitas trades de poucas carteiras
  if (tradesPerWallet > 5) {
    concentrationScore = Math.min((tradesPerWallet - 5) * 5, 30);
  }

  // Timing Score: activity em janelas curtas
  if (tradesPerHour > 10) {
    timingScore = Math.min((tradesPerHour - 5) * 3, 30);
  }

  // Score final com ajuste de confiança
  const rawScore = volumeScore + concentrationScore + timingScore;
  const finalScore = Math.min(rawScore, 100);

  // Penaliza se score é muito baixo (não é anomalia)
  return finalScore < 20 ? 0 : finalScore;
}

/** Active alert records and the evidence needed to group them. Works with an empty score table. */
export async function readIndividualTerminalAnomalies(db: Db, signal?: AbortSignal) {
  const { data, error } = await abortable(
    db
      .from("trade_anomalies")
      .select(
        "id,wallet_id,match_id,condition_id,anomaly_type,score,detected_at,details,wallet:wallet_addresses(address,alias)",
      )
      .eq("resolved", false)
      .order("detected_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(201),
    signal,
  );
  if (error) throw error;
  const rows = (data ?? []).slice(0, 200) as Array<{
    id: string;
    wallet_id: string | null;
    match_id: string | null;
    condition_id: string;
    anomaly_type: string;
    score: number;
    detected_at: string;
    details: unknown;
    wallet: { address: string; alias: string | null } | null;
  }>;
  try {
    const links = await readConditionClaims(
      db,
      rows.map((r) => r.condition_id),
      signal,
    );
    const matches = await readTerminalMatchNames(
      db,
      [
        ...rows.map((r) => r.match_id).filter((id): id is string => !!id),
        ...links.map((l) => l.match_id),
      ],
      signal,
    );
    return { rows, links, matches, limited: (data ?? []).length > 200, linkReadFailed: false };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      rows,
      links: [],
      matches: [],
      limited: (data ?? []).length > 200,
      linkReadFailed: true,
    };
  }
}

export async function readConditionClaims(db: Db, conditions: string[], signal?: AbortSignal) {
  const ids = [...new Set(conditions.map(conditionKey))];
  const rows: ConditionLink[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const buffer = ids.slice(i, i + 40);
    const canonical = buffer.filter((id) => /^0x[0-9a-f]{64}$/.test(id));
    const other = buffer.filter((id) => !/^0x[0-9a-f]{64}$/.test(id));
    if (canonical.length)
      rows.push(
        ...(await aggregateRows(
          () =>
            db
              .from("match_market_links")
              .select("id,condition_id,match_id,market_name,outcome_0_condition,outcome_1_condition")
              .or(canonical.map((id) => `condition_id.ilike.${id}`).join(",")),
          signal,
        )),
      );
    if (other.length)
      rows.push(
        ...(await aggregateRows(
          () =>
            db
              .from("match_market_links")
              .select("id,condition_id,match_id,market_name,outcome_0_condition,outcome_1_condition")
              .in("condition_id", other),
          signal,
        )),
      );
  }
  return rows;
}

async function readTerminalMatchNames(db: Db, matchIds: string[], signal?: AbortSignal) {
  const ids = [...new Set(matchIds)];
  const rows: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await abortable(
      db
        .from("matches")
        .select(`id,team1_id,team2_id,format,status,scheduled_at,${MATCH_RELATIONS}`)
        .in("id", ids.slice(i, i + 100)),
      signal,
    );
    if (error) throw error;
    rows.push(...(data ?? []).map(normalizedMatch));
  }
  return rows;
}

/** Complete read of what was stored, not a claim that provider history is complete. */
export function readWalletLedger(db: Db, walletId: string, asOf: string, signal?: AbortSignal) {
  return aggregateRows(
    () =>
      db
        .from("wallet_trades")
        .select(
          "id,wallet_id,condition_id,token_id,outcome,outcome_index,side,size,price,timestamp,transaction_hash,block_number,log_index,received_at,created_at",
        )
        .eq("wallet_id", walletId)
        .lte("created_at", asOf)
        .lte("timestamp", asOf),
    signal,
  );
}

export function readTerminalConditionTrades(
  db: Db,
  condition: string,
  since: string,
  asOf: string,
) {
  return aggregateRows(() =>
    db
      .from("wallet_trades")
      .select("id,wallet_id,timestamp,side,size,price,value_usd")
      .ilike("condition_id", condition)
      .gte("timestamp", since)
      .lte("timestamp", asOf)
      .lte("received_at", asOf)
      .lte("created_at", asOf),
  );
}

export type TerminalMatchProof = {
  market: {
    state: "present" | "unconfirmed" | "unknown" | "conflict";
    conditions: Array<{
      conditionId: string;
      source: "registered" | "session";
      marketUrl?: string;
    }>;
    conflicts: string[];
    invalidConditions: string[];
  };
  activity: { state: "present" | "none" | "unknown"; count: number | null };
  alerts: { state: "present" | "none" | "unknown"; count: number | null };
};

/** Project already batched/cached reads. Counts describe these stored rows only,
 * never provider completeness, and no saved score substitutes for an alert row.
 */
export function projectTerminalMatchEvidence(input: {
  matches: readonly { id: string; marketLinks?: readonly { condition_id: string }[] }[];
  registeredClaims?: readonly ConditionLink[];
  verifiedLinks?: readonly (ConditionLink & { marketUrl?: string })[];
  trades?: readonly { id: string; condition_id: string; timestamp: string }[];
  alertReport?: {
    rows: readonly {
      id: string;
      condition_id: string;
      match_id: string | null;
      detected_at: string;
    }[];
    links: readonly ConditionLink[];
    linkReadFailed: boolean;
  };
  asOf: string;
}): Map<string, TerminalMatchProof> {
  const asOf = Date.parse(input.asOf);
  const since = asOf - 24 * 3600_000;
  const claimsKnown = input.registeredClaims !== undefined && Number.isFinite(asOf);
  const alertLinks = input.alertReport?.linkReadFailed ? [] : (input.alertReport?.links ?? []);
  const rawRegistered = [...(input.registeredClaims ?? []), ...alertLinks];
  const rawLinks = [...rawRegistered, ...(input.verifiedLinks ?? [])];
  const canonical = (link: Pick<ConditionLink, "condition_id">) =>
    /^0x[0-9a-f]{64}$/i.test(link.condition_id);
  const registered = rawRegistered.filter(canonical);
  const links = [...registered, ...(input.verifiedLinks ?? []).filter(canonical)];
  const owners = uniqueConditionLinks(links);
  const registeredKeys = new Set(
    registered.map((link) => JSON.stringify([conditionKey(link.condition_id), link.match_id])),
  );
  const verifiedUrls = new Map<string, string>();
  for (const link of input.verifiedLinks ?? []) {
    if (!canonical(link) || !link.marketUrl) continue;
    try {
      const url = new URL(link.marketUrl);
      if (
        url.origin === "https://polymarket.com" &&
        !url.username &&
        !url.password &&
        /^\/event\/[a-z0-9][a-z0-9-]*$/.test(url.pathname)
      )
        verifiedUrls.set(
          JSON.stringify([conditionKey(link.condition_id), link.match_id]),
          `${url.origin}${url.pathname}`,
        );
    } catch {
      /* Untrusted or malformed cache URLs never become external links. */
    }
  }
  const result = new Map<string, TerminalMatchProof>();
  for (const match of input.matches) {
    const conditions = claimsKnown
      ? [...owners]
          .filter(([, owner]) => owner === match.id)
          .map(([conditionId]) => {
            const key = JSON.stringify([conditionId, match.id]);
            const marketUrl = verifiedUrls.get(key);
            return {
              conditionId,
              source: registeredKeys.has(key) ? ("registered" as const) : ("session" as const),
              ...(marketUrl ? { marketUrl } : {}),
            };
          })
      : [];
    const conflicts = claimsKnown
      ? [
          ...new Set(
            links
              .filter(
                (link) =>
                  link.match_id === match.id &&
                  owners.get(conditionKey(link.condition_id)) === null,
              )
              .map((link) => conditionKey(link.condition_id)),
          ),
        ]
      : [];
    const invalidConditions = [
      ...new Set([
        ...rawLinks
          .filter((link) => link.match_id === match.id && !canonical(link))
          .map((link) => link.condition_id),
        ...(match.marketLinks ?? [])
          .filter((link) => !canonical(link))
          .map((link) => link.condition_id),
      ]),
    ];
    result.set(match.id, {
      market: {
        state: !claimsKnown
          ? "unknown"
          : conditions.length
            ? "present"
            : conflicts.length
              ? "conflict"
              : invalidConditions.length
                ? "unknown"
                : "unconfirmed",
        conditions,
        conflicts,
        invalidConditions,
      },
      activity: { state: "unknown", count: null },
      alerts: { state: "unknown", count: null },
    });
  }
  if (claimsKnown && input.trades !== undefined) {
    const counts = new Map<string, Set<string>>(),
      invalid = new Set<string>();
    for (const trade of input.trades) {
      const owner = owners.get(conditionKey(trade.condition_id));
      if (!owner || !result.has(owner)) continue;
      const at = Date.parse(trade.timestamp);
      if (!trade.id || !Number.isFinite(at)) {
        invalid.add(owner);
        continue;
      }
      if (at < since || at > asOf) continue;
      const ids = counts.get(owner) ?? new Set<string>();
      ids.add(trade.id);
      counts.set(owner, ids);
    }
    for (const [id, proof] of result) {
      if (proof.market.state !== "present" || invalid.has(id)) continue;
      const count = counts.get(id)?.size ?? 0;
      proof.activity = { state: count ? "present" : "none", count };
    }
  }
  if (claimsKnown && input.alertReport && !input.alertReport.linkReadFailed) {
    const counts = new Map<string, Set<string>>(),
      invalid = new Set<string>();
    for (const alert of input.alertReport.rows) {
      const id = anomalyMatchId(alert, owners);
      // Direct FK and condition ownership must agree; conflicting records prove no attribution.
      if (!id) {
        if (alert.match_id && result.has(alert.match_id)) invalid.add(alert.match_id);
        for (const link of links)
          if (
            conditionKey(link.condition_id) === conditionKey(alert.condition_id) &&
            result.has(link.match_id)
          )
            invalid.add(link.match_id);
        continue;
      }
      if (!result.has(id)) continue;
      const at = Date.parse(alert.detected_at);
      if (!alert.id || !Number.isFinite(at) || at > asOf) {
        invalid.add(id);
        continue;
      }
      const ids = counts.get(id) ?? new Set<string>();
      ids.add(alert.id);
      counts.set(id, ids);
    }
    for (const [id, proof] of result) {
      if (invalid.has(id)) continue;
      const count = counts.get(id)?.size ?? 0;
      proof.alerts = { state: count ? "present" : "none", count };
    }
  }
  return result;
}
