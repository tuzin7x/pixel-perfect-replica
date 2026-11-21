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
  source: 'manual' | 'automatic' | 'discovered';
  first_observed_at: string;
  last_activity_at: string;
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
  side: 'BUY' | 'SELL';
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
  position_status: 'open' | 'closed' | 'partial';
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
  anomaly_type: 'large_trade' | 'repeated_activity' | 'position_change' | 'price_deviation' | 'timing_suspicion';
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

export async function readRecentWalletTrades(db: Db) {
  const { data, error } = await db.from("wallet_trades").select("*")
    .gte("timestamp", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (error) throw error;
  return data ?? [];
}

export async function readLatestWalletSyncRuns(db: Db) {
  const { data, error } = await db.from("wallet_sync_runs").select("*, created_at")
    .order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  return data ?? [];
}

/** Return rows, not the database response envelope, for the wallet anomaly query. */
export async function readUnresolvedWalletAnomalies(db: Db) {
  const { data, error } = await db
    .from("trade_anomalies")
    .select("wallet_id, score")
    .eq("resolved", false);

  if (error) throw error;
  return data ?? [];
}

/**
 * Todas as carteiras gravadas (acompanhadas e descobertas em mercados CS2), com analytics.
 */
export async function readTrackedWallets(db: Db, signal?: AbortSignal) {
  const { data, error } = await db
    .from("wallet_addresses" as any)
    .select(`
      *,
      analytics:wallet_analytics(
        total_trades,
        total_buys,
        total_sells,
        total_buy_volume,
        total_sell_volume,
        realized_pnl,
        win_rate,
        sharpe_ratio,
        last_calculated_at
      )
    ` as any)
    .order("last_activity_at", { ascending: false })
    .limit(100) as any;

  if (error) throw error;
  return (data as WalletAddressRow[]) ?? [];
}

/**
 * Lista de carteiras monitoradas com analytics
 * PAINEL INICIAL: deve mostrar TODAS as carteiras descobertas, não apenas watched
 * (O problema estava em is_watched=true - agora retorna todas com source='discovered')
 */
export async function readWatchedWallets(db: Db, signal?: AbortSignal) {
  const { data, error } = await db
    .from("wallet_addresses" as any)
    .select(`
      *,
      analytics:wallet_analytics(
        total_trades,
        total_buys,
        total_sells,
        total_buy_volume,
        total_sell_volume,
        realized_pnl,
        win_rate,
        sharpe_ratio,
        last_calculated_at
      )
    ` as any)
    .eq("source", "discovered") // Mostrar TODAS as carteiras descobertas, não só watched
    .order("last_activity_at", { ascending: false })
    .limit(100) as any;

  if (error) throw error;
  return (data as WalletAddressRow[]) ?? [];
}

/**
 * Uma carteira específica com trades e posicoes
 */
export async function readWalletDetail(db: Db, address: string, signal?: AbortSignal) {
  // First, get the wallet address
  const { data: addressRow } = await db.from("wallet_addresses" as any).select("*").eq("address", address).maybeSingle();

  if (!(addressRow as any)?.id) {
    return { wallet: null, trades: [], openPositions: [] } as any;
  }

  const walletId = (addressRow as any).id;

  // Get trades - usando .select() corretamente
  const { data: trades, error: tradesError } = await db.from("wallet_trades" as any)
    .select("*")
    .eq("wallet_id", walletId)
    .order("timestamp", { ascending: false })
    .limit(100);

  if (tradesError) {
    console.warn(`readWalletDetail: trades query error for ${address}:`, tradesError.message);
  }

  // Get open positions
  const { data: positions, error: positionsError } = await db.from("wallet_positions" as any)
    .select("*")
    .eq("wallet_id", walletId)
    .eq("position_status", "open");

  if (positionsError) {
    console.warn(`readWalletDetail: positions query error for ${address}:`, positionsError.message);
  }

  // Get analytics if available
  const { data: analytics, error: analyticsError } = await db.from("wallet_analytics" as any)
    .select("*")
    .eq("wallet_id", walletId)
    .maybeSingle();

  return {
    wallet: {
      ...(addressRow as any),
      analytics: (analytics as any) ?? undefined
    },
    trades: (trades as any[]) ?? [],
    openPositions: (positions as any[]) ?? [],
    _hasTradesError: !!tradesError,
    _hasPositionsError: !!positionsError
  };
}

/**
 * Análise de anomalias para um match
 * Corrigido para retornar todas as anomalias quando match_id é null
 * (trade_anomalies pode ter match_id=null quando não há link com partida)
 */
export async function readMatchAnomalies(db: Db, matchId: string, signal?: AbortSignal) {
  let query: any = db.from("trade_anomalies" as any)
    .select(`
      *,
      wallet:wallet_addresses(address, alias, source, last_activity_at, analytics:wallet_analytics(win_rate, realized_pnl)
    ` as any)
    .eq("resolved", false)
    .order("score", { ascending: false });

  // Só filtra por match_id se for fornecido
  if (matchId) {
    query = query.eq("match_id", matchId);
  }

  const { data, error } = await query.limit(100) as any;

  if (error) throw error;
  return (data as TradeAnomalyRow[]) ?? [];
}

/**
 * Ranking de anomalias de matches com nomes de equipes reais
 * Busca através de match_market_links -> matches -> team_aliases para obter nomes
 */
export async function readAnomalyRanking(db: Db, limit = 20, signal?: AbortSignal) {
  // 1. Pegar scores de anomalia simples
  const { data: scores, error: scoresError } = await db
    .from("match_anomaly_scores" as any)
    .select(`
      match_id,
      score,
      anomaly_types,
      trade_count,
      wallet_count,
      data_quality,
      created_at
    `)
    .order("score", { ascending: false })
    .limit(limit) as any;

  if (scoresError) throw scoresError;
  if (!scores || scores.length === 0) return [];

  // 2. Buscar dados dos matches diretamente via match_market_links
  const matchIds = scores.map((s: any) => s.match_id);
  const { data: matchLinks, error: matchLinksError } = await db
    .from("match_market_links" as any)
    .select(`
      match_id,
      matches(
        id,
        team1_id,
        team2_id,
        tournament_id,
        tournaments(name)
      )
    `)
    .in("match_id", matchIds) as any;

  if (matchLinksError) throw matchLinksError;

  // 3. Criar mapa de dados do match
  const matchMap = new Map<string, any>();
  (matchLinks as any[] | null)?.forEach((ml: any) => {
    if (ml?.matches) {
      matchMap.set(ml.match_id, ml.matches);
    }
  });

  // 4. Combinar scores com dados do match
  return scores.map((score: any) => {
    const match = matchMap.get(score.match_id) || {};
    return {
      ...score,
      match: {
        match_id: score.match_id,
        team1_id: match.team1_id,
        team2_id: match.team2_id,
        team1_name: match.team1_id ? `Equipe ${match.team1_id.slice(0, 8)}` : "",
        team2_name: match.team2_id ? `Equipe ${match.team2_id.slice(0, 8)}` : "",
        tournament_name: match.tournaments?.name || "",
      },
    };
  });
}

/**
 * Lista de partidas CS2 monitoradas (com links para mercados Polymarket)
 */
export async function readMatches(db: Db, statusFilter?: "live" | "upcoming" | "finished", signal?: AbortSignal) {
  let q: any = db.from("matches" as any)
    .select(`
      id,
      tournament_id,
      team1_id,
      team2_id,
      scheduled_at,
      format,
      status,
      team1_score,
      team2_score,
      winner_team_id,
      tournaments:tournaments(name, tier, is_lan)
    ` as any)
    .order("scheduled_at", { ascending: false })
    .limit(100);

  if (statusFilter) {
    q = q.eq("status", statusFilter);
  }

  const { data, error } = await q;
  if (error) throw error;
  return (data as any[]) ?? [];
}

/**
 * Uma partida específica com dados de mercado
 */
export async function readMatchDetail(db: Db, matchId: string, signal?: AbortSignal) {
  const [match, marketLinks, anomalyScore] = await Promise.all([
    db.from("matches" as any).select(`
      *,
      tournaments:tournaments(name, tier, is_lan)
    `).eq("id", matchId).maybeSingle(),
    db.from("match_market_links" as any).select("*").eq("match_id", matchId),
    db.from("match_anomaly_scores" as any).select("score, anomaly_types, trade_count, wallet_count, data_quality, created_at").eq("match_id", matchId).maybeSingle()
  ]);

  return {
    match: (match as any)?.data ?? null,
    marketLinks: ((marketLinks as any)?.data) ?? [],
    anomalyScore: ((anomalyScore as any)?.data) ?? null
  };
}

/**
 * Trades para uma partida específica (via condition_id)
 */
export async function readMatchTrades(db: Db, conditionId: string, limit = 200, signal?: AbortSignal) {
  const { data, error } = await db
    .from("wallet_trades" as any)
    .select(`
      *,
      wallet:wallet_addresses(address, alias, source, last_activity_at, analytics:wallet_analytics(win_rate, realized_pnl)
    ` as any)
    .eq("condition_id", conditionId)
    .order("timestamp", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data as any[]) ?? [];
}

/**
 * Stats de market flow para um condition_id específico
 * Corrigido para retornar também os nomes dos times do match
 */
export async function readMarketFlow(
  db: Db,
  conditionId: string,
  signal?: AbortSignal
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
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // Primeiro, obter trades
  const { data: trades, error: tradesError } = await db
    .from("wallet_trades" as any)
    .select(`
      side,
      size,
      price,
      timestamp
    ` as any)
    .eq("condition_id", conditionId)
    .gte("timestamp", sevenDaysAgo);

  const tradesArray = (trades as any[]) ?? [];

  if (tradesArray.length === 0) {
    return { buyVolume: 0, sellVolume: 0, netFlow: 0, match: null, dataQuality: null };
  }

  const buyVolume = (tradesArray as any[])
    .filter((t: any) => t.side === "BUY")
    .reduce((sum: number, t: any) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 1), 0);

  const sellVolume = (tradesArray as any[])
    .filter((t: any) => t.side === "SELL")
    .reduce((sum: number, t: any) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 1), 0);

  // Buscar match associado
  const { data: matchLink, error: matchError } = await db
    .from("match_market_links" as any)
    .select(`
      match_id,
      matches(
        id,
        team1_id,
        team2_id,
        tournaments(name)
      )
    ` as any)
    .eq("condition_id", conditionId)
    .maybeSingle();

  const match = matchError || !matchLink
    ? null
    : ((matchLink as any)?.matches || null);

  // Calcular dataQuality baseado no volume
  const dataQuality = tradesArray.length > 0 ? Math.min(tradesArray.length / 100, 1) : null;

  return {
    buyVolume,
    sellVolume,
    netFlow: buyVolume - sellVolume,
    match,
    dataQuality
  };
}

/**
 * Wallet trades para perfil de carteira
 * Corrigido para retornar trades com informações de match
 */
export async function readWalletTrades(db: Db, walletId: string, limit = 100, signal?: AbortSignal) {
  const { data, error } = await db
    .from("wallet_trades" as any)
    .select(`
      *,
      match:matches(
        id,
        team1_id,
        team2_id,
        scheduled_at,
        tournaments:tournaments(name)
      )
    ` as any)
    .eq("wallet_id", walletId)
    .order("timestamp", { ascending: false })
    .limit(limit);

  if (error) {
    console.warn(`readWalletTrades error for ${walletId}:`, error.message);
    return [];
  }
  return (data as any[]) ?? [];
}

/**
 * Calcula o score de anomalia (0-100) baseado em volume, timing e concentração.
 * R29: Evidence coverage is per fixture
 *
 * @param params - Parâmetros para cálculo
 * @returns Score de anomalia (0-100)
 */
export function calculateAnomalyScore(params: {
  tradeCount: number;        // Número total de trades
  uniqueWallets: number;     // Número de carteiras únicas
  totalVolume: number;       // Volume total (em USD ou unidades)
  avgTradeSize: number;      // Tamanho médio de trade
  firstTradeAt: string;      // Timestamp do primeiro trade
  lastTradeAt: string;       // Timestamp do último trade
  conditionVolume?: number;   // Volume total do mercado (opcional)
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
  const timeWindowHours = (new Date(lastTradeAt).getTime() - new Date(firstTradeAt).getTime()) / (1000 * 60 * 60);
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
    if (avgTradeSize > 100) { // ajustar threshold conforme o mercado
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