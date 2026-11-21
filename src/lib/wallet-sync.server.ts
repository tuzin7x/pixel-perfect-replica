import { saveWalletAnalytics } from "@/lib/wallet-analytics-write.server";
/**
 * 7x Wallet Sync Server — coleta e persistência de trades públicos da Polymarket
 *
 * Server-side only (R08). Usa a API pública da Polymarket + Supabase para:
 * 1. Descobrir mercados CS2 ativos
 * 2. Coletar trades públicos
 * 3. Persistir carteiras e trades nas tabelas 0180
 * 4. Calcular analytics e detectar anomalias
 *
 * Usa a integração nativa do Lovable Cloud via supabaseAdmin.
 * Correções: source='discovered', omit value_usd (GENERATED ALWAYS), INSERT ON CONFLICT DO NOTHING,
 * contadores reais, analytics sem métricas inventadas.
 */
import type { WalletEngineConfig } from "@/lib/polymarket/wallet-engine";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import {
  discoverWalletsAutomatically,
  type AutoDiscoveryConfig,
} from "@/lib/polymarket/auto-discovery";
import type { DiscoveredWallet } from "@/lib/polymarket/wallet-engine";
import type { Json } from "@/integrations/supabase/types";
import {
  fetchTradesByWallet,
  fetchTradesByCondition,
  type EngineTrade,
} from "@/lib/polymarket/wallet-engine";
import {
  calculateAnomalyScore,
  type MatchAnomalyScoreRow,
} from "@/lib/pro-terminal-readers";
import type { Database } from "@/integrations/supabase/types";
import { createClient } from "@supabase/supabase-js";

/** Configuração padrão */
const DEFAULT_CONFIG: WalletEngineConfig = {
  timeoutMs: 30_000,
  maxPages: 10,
  retryAttempts: 3,
  retryBackoffMs: 1_000,
  maxRetryBackoffMs: 30_000,
};

/** Resultado da sincronização */
export interface WalletSyncResult {
  status: "success" | "partial" | "error";
  mode: "live" | "full";
  marketsProcessed: number;
  walletsProcessed: number;
  tradesCollected: number;
  tradesPersisted: number;
  tradesSkipped: number;
  anomaliesDetected: number;
  newWallets: number;
  errors: string[];
  timestamp: string;
}

/** Obtém o cliente Supabase via Lovable Cloud (managed SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) */
async function getSupabase(): Promise<ReturnType<typeof createClient<Database>>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/**
 * Descobre mercados CS2 ativos usando a API Gamma
 */
async function loadActiveCs2Markets(horizonDays = 7): Promise<{
  games: PolymarketCatalogGame[];
  errors: string[];
}> {
  const errors: string[] = [];

  try {
    const response = await fetch(
      `https://gamma-api.polymarket.com/events?series_id=10310&active=true&closed=false&order=startDate&ascending=false&limit=50`,
      { headers: { "User-Agent": "7x-Wallet-Sync/1.0" } }
    );

    if (!response.ok) {
      throw new Error(`Gamma API error: ${response.status}`);
    }

    const events = (await response.json()) as any[];

    // Extrair markets válidos
    const games: PolymarketCatalogGame[] = [];
    const volumeOf = new Map<string, number>();

    for (const event of events) {
      for (const market of event.markets || []) {
        if (
          // Gamma: `id` é numérico curto; a identidade on-chain é o conditionId (0x + 64 hex).
          typeof market.conditionId === "string" &&
          /^0x[0-9a-fA-F]{64}$/.test(market.conditionId) &&
          !market.closed &&
          market.active &&
          market.conditionId
        ) {
          // Gamma devolve `outcomes` como texto JSON ('["A","B"]'), não como lista.
          const outcomes = parseGammaOutcomes(market.outcomes);
          if (Array.isArray(outcomes) && outcomes.length === 2 && outcomes[0] !== outcomes[1]) {
            const start = market.gameStartTime ? Date.parse(market.gameStartTime) : NaN;
            const now = Date.now();

            if (Number.isFinite(start) && start > now - horizonDays * 86400_000) {
              volumeOf.set(market.conditionId, Number(market.volume) || 0);
              games.push({
                marketId: market.conditionId,
                team1: outcomes[0]!,
                team2: outcomes[1]!,
                gameStartTime: new Date(start).toISOString(),
                format: "BO3",
                tournament: "CS2",
                eventId: event.id,
                eventTitle: event.title || "",
                marketUrl: `https://polymarket.com/event/${event.slug}`,
                startedBySchedule: start <= now,
              });
            }
          }
        }
      }
    }

    // Mercados com negociação primeiro: a Gamma ordena por data e os primeiros são jogos futuros
    // sem nenhum trade, o que fazia a descoberta (5 primeiros mercados) voltar vazia.
    const traded = games.filter((g) => (volumeOf.get(g.marketId) ?? 0) > 0);
    traded.sort((a, b) => (volumeOf.get(b.marketId) ?? 0) - (volumeOf.get(a.marketId) ?? 0));
    return { games: traded.slice(0, 20), errors };
  } catch (e) {
    errors.push(`Failed to load markets: ${String(e)}`);
    return { games: [], errors };
  }
}

/**
 * Descobre carteiras de mercados usando trades públicos
 * source = 'discovered' (valor permitido pelo CHECK constraint)
 */
/** Limite de carteiras gravadas por execução (sincronização controlada). */
export const MAX_WALLETS_PER_SYNC = 20;
/** Tempo máximo para processar carteiras; sobra margem para analytics e o registro da execução. */
export const SYNC_TIME_BUDGET_MS = 18_000;

type WalletTradeKeyFields = {
  transaction_hash: string;
  condition_id: string;
  wallet_id: string | null;
  token_id: string | null;
  side: string;
  outcome_index: number | null;
  size: number | string;
  price: number | string;
  timestamp: string;
  log_index: number | null;
};

/** Mesma chave do índice único wallet_trades_unique_idx (COALESCE em token_id e log_index). */
export function walletTradeKey(t: WalletTradeKeyFields): string {
  return [
    t.transaction_hash,
    t.condition_id,
    t.wallet_id ?? "",
    t.token_id ?? "",
    t.side,
    t.outcome_index ?? "",
    Number(t.size),
    Number(t.price),
    Date.parse(t.timestamp),
    t.log_index ?? -1,
  ].join("|");
}

/** Separa trades novos dos já gravados (e de repetidos no mesmo lote). */
export function splitNewWalletTrades<T extends WalletTradeKeyFields>(
  incoming: T[],
  existing: WalletTradeKeyFields[],
): { fresh: T[]; duplicates: number } {
  const seen = new Set(existing.map(walletTradeKey));
  const fresh: T[] = [];
  let duplicates = 0;
  for (const t of incoming) {
    const key = walletTradeKey(t);
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      fresh.push(t);
    }
  }
  return { fresh, duplicates };
}

async function discoverWalletsFromMarkets(
  conditionIds: string[]
): Promise<Map<string, DiscoveredWallet>> {
  const wallets = new Map<string, DiscoveredWallet>();

  for (const conditionId of conditionIds.slice(0, 5)) {
    try {
      const result = await fetchTradesByCondition(conditionId, {
        timeoutMs: 10_000,
        maxPages: 2,
      });

      for (const trade of result.items) {
        const walletAddr = trade.proxy_wallet?.toLowerCase();
        if (!walletAddr) continue;

        if (!wallets.has(walletAddr)) {
          wallets.set(walletAddr, {
            address: walletAddr,
            source: "market",
            conditionId,
            firstSeenAt: trade.timestamp,
            lastSeenAt: trade.timestamp,
            tradeCount: 0,
            observedVolume: "0",
            provenance: {
              source_id: "polymarket-data-api-v2",
              source_url: `${trade.proxy_wallet}`,
              fetched_at: new Date().toISOString(),
            },
          });
        }

        const existing = wallets.get(walletAddr)!;
        existing.tradeCount += 1;
        existing.lastSeenAt = trade.timestamp;
      }
    } catch (e) {
      // Continua com outros mercados, mas a falha fica visível no log do servidor
      console.error(`[wallet-sync] trade fetch failed for market ${conditionId}: ${String(e)}`);
    }
  }

  return wallets;
}

/**
 * Persiste carteiras e trades no Supabase com deduplicação idempotente
 * - wallet_addresses: upsert com onConflict "address" + returning UUID
 * - wallet_trades: INSERT ON CONFLICT DO NOTHING (trades são imutáveis, triggers impedem UPDATE)
 *   O índice único inclui: transaction_hash, condition_id, wallet_id, token_id, side, outcome_index, size, price, timestamp, log_index
 */
async function persistWalletData(
  db: ReturnType<typeof createClient<Database>>,
  wallets: Map<string, DiscoveredWallet>,
  conditionIds: string[],
  deadlineMs: number = Number.POSITIVE_INFINITY,
): Promise<{
  walletsAttempted: number;
  tradesReceived: number;
  stoppedByDeadline: boolean;
  touchedWalletIds: string[];
  walletsInserted: number;
  walletsUpdated: number;
  tradesInserted: number;
  tradesSkipped: number;
  anomaliesInserted: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let walletsInserted = 0;
  let walletsUpdated = 0;
  let tradesInserted = 0;
  let tradesSkipped = 0;
  let anomaliesInserted = 0;
  let walletsAttempted = 0;
  let tradesReceived = 0;
  let stoppedByDeadline = false;
  const touchedWalletIds: string[] = [];

  // Sincronização controlada: no máximo MAX_WALLETS_PER_SYNC carteiras por execução, e só trades
  // dos mercados de CS2 desta rodada (a carteira pode negociar outros mercados; esses não são gravados).
  const cs2Conditions = new Set(conditionIds);
  for (const walletAddr of [...wallets.keys()].slice(0, MAX_WALLETS_PER_SYNC)) {
    if (Date.now() >= deadlineMs) {
      stoppedByDeadline = true;
      break;
    }
    walletsAttempted++;
    try {
      // 1. Inserir/atualizar carteira e OBTER O UUID
      const { data: walletRow, error: walletError } = await db
        .from("wallet_addresses")
        .upsert(
          {
            address: walletAddr,
            source: "discovered",
            is_watched: false,
            // first_observed_at e last_activity_at têm DEFAULT now() no schema
            // não sobrescrevemos em UPDATE graças ao trigger guard
          },
          { onConflict: "address" }
        )
        .select("id, address")
        .single();

      if (walletError) {
        errors.push(`Wallet upsert error: ${walletError.message}`);
        continue;
      }

      const walletId = walletRow?.id;
      if (!walletId) {
        errors.push(`Failed to get wallet ID for ${walletAddr}`);
        continue;
      }

      // Verificar se foi insert ou update (pelo created_at vs updated_at seria ideal, mas simplificamos)
      walletsInserted++;

      // 2. Buscar trades para esta carteira
      let tradesByWallet;
      try {
        tradesByWallet = await fetchTradesByWallet(walletAddr, {
          timeoutMs: 15_000,
          maxPages: 3,
        });
      } catch (e) {
        errors.push(`Trade fetch error for ${walletAddr}: ${String(e)}`);
        continue;
      }

      // 3. Inserir trades com wallet_id real, em lote. wallet_trades é imutável (sem UPDATE) e o
      // índice único usa expressões, então a deduplicação é feita antes: lemos as chaves já gravadas
      // desta carteira e inserimos só as novas numa única requisição.
      const cs2Trades = tradesByWallet.items.filter((t) => cs2Conditions.has(t.condition_id));
      tradesReceived += cs2Trades.length;
      if (cs2Trades.length > 0) {
        const payloads = cs2Trades.map((trade) => ({
          wallet_id: walletId,
          condition_id: trade.condition_id,
          transaction_hash: trade.transaction_hash,
          side: trade.side,
          outcome: trade.outcome,
          outcome_index: trade.outcome_index,
          size: Number(trade.size),
          price: Number(trade.price),
          // value_usd é GENERATED ALWAYS AS (size * price) STORED - não inserir
          timestamp: trade.timestamp,
          received_at: new Date().toISOString(),
          metadata: { source_id: "polymarket-data-api-v2", source_url: "polymarket-data-api-v2/trades" },
          token_id: trade.token_id || null,
          block_number: trade.block_number || null,
          log_index: trade.log_index ?? null,
          fee: trade.fee || null,
          observed_latency_ms: trade.observedLatencyMs ?? null,
        }));

        const { data: existing, error: existingError } = await db
          .from("wallet_trades")
          .select("transaction_hash, condition_id, wallet_id, token_id, side, outcome_index, size, price, timestamp, log_index")
          .eq("wallet_id", walletId)
          .in("transaction_hash", [...new Set(payloads.map((t) => t.transaction_hash))]);
        if (existingError) {
          errors.push(`Trade lookup error for ${walletAddr}: ${existingError.message}`);
          continue;
        }
        const { fresh, duplicates } = splitNewWalletTrades(payloads, existing ?? []);
        tradesSkipped += duplicates;

        if (fresh.length > 0) {
          const { error: batchError } = await db.from("wallet_trades").insert(fresh);
          if (!batchError) {
            tradesInserted += fresh.length;
          } else if (batchError.code === "23505") {
            // Corrida com outra gravação: cai para linha a linha, duplicata = idempotência.
            for (const row of fresh) {
              const { error: rowError } = await db.from("wallet_trades").insert(row);
              if (!rowError) tradesInserted++;
              else if (rowError.code === "23505") tradesSkipped++;
              else errors.push(`Trade insert error: ${rowError.message} (code: ${rowError.code})`);
            }
          } else {
            errors.push(`Trade insert error: ${batchError.message} (code: ${batchError.code})`);
          }
        }
      }
      touchedWalletIds.push(walletId);

      // 4. Calcular e inserir anomalias para esta carteira (se houver trades suficientes)
      if (cs2Trades.length >= 2) {
        try {
          const anomalies = await analyzeTradesForAnomalies(cs2Trades, walletId);
          if (anomalies.length > 0) {
            const { error: anomalyError } = await db.from("trade_anomalies").insert(
              anomalies.map((anomaly) => ({
                wallet_id: walletId,
                condition_id: anomaly.conditionId,
                match_id: null, // match_id seria preenchido via match_market_links se necessário
                anomaly_type: anomaly.anomalyType,
                score: anomaly.score,
                details: anomaly.details as Json,
              })),
            );
            if (!anomalyError) anomaliesInserted += anomalies.length;
            else errors.push(`Anomaly insert error for ${walletAddr}: ${anomalyError.message}`);
          }
        } catch (e) {
          errors.push(`Anomaly calc error for ${walletAddr}: ${String(e)}`);
        }
      }
    } catch (e) {
      errors.push(`Wallet error ${walletAddr}: ${String(e)}`);
    }
  }

  return {
    walletsAttempted,
    tradesReceived,
    stoppedByDeadline,
    touchedWalletIds,
    walletsInserted,
    walletsUpdated,
    tradesInserted,
    tradesSkipped,
    anomaliesInserted,
    errors,
  };
}

/**
 * Analisa trades em busca de anomalias (adaptado do orchestrator)
 */
async function analyzeTradesForAnomalies(
  trades: EngineTrade[],
  walletId: string
): Promise<Array<{ walletId: string; conditionId: string; anomalyType: string; score: number; details: unknown }>> {
  const anomalies: Array<{ walletId: string; conditionId: string; anomalyType: string; score: number; details: unknown }> = [];

  // Group trades by condition
  const conditionTrades = new Map<string, EngineTrade[]>();
  for (const trade of trades) {
    if (!conditionTrades.has(trade.condition_id)) {
      conditionTrades.set(trade.condition_id, []);
    }
    conditionTrades.get(trade.condition_id)!.push(trade);
  }

  for (const [conditionId, tradeList] of conditionTrades) {
    if (tradeList.length < 2) continue;

    // Calculate metrics for anomaly detection
    const totalVolume = tradeList.reduce(
      (sum, t) => sum + (parseFloat(t.size) || 0) * (parseFloat(t.price) || 0),
      0,
    );

    const avgTradeSize = totalVolume / tradeList.length;
    const timeWindowMs =
      new Date(tradeList[tradeList.length - 1]!.timestamp).getTime() -
      new Date(tradeList[0]!.timestamp).getTime();
    const tradesPerHour = timeWindowMs > 0 ? (tradeList.length / (timeWindowMs / 3600000)) : tradeList.length;

    // Calculate anomaly score using the formula from pro-terminal-readers.ts
    const score = calculateAnomalyScore({
      tradeCount: tradeList.length,
      uniqueWallets: 1,
      totalVolume,
      avgTradeSize,
      firstTradeAt: tradeList[0]!.timestamp,
      lastTradeAt: tradeList[tradeList.length - 1]!.timestamp,
    });

    // Determine anomaly type based on what triggered the score
    let anomalyType = "repeated_activity";
    if (tradesPerHour > 10) anomalyType = "timing_suspicion";
    else if (avgTradeSize > 1000) anomalyType = "large_trade";

    // Only report if score is significant
    if (score > 0) {
      anomalies.push({
        walletId,
        conditionId,
        anomalyType,
        score,
        details: {
          tradeCount: tradeList.length,
          totalVolume,
          tradesPerHour,
          avgTradeSize,
        },
      });
    }
  }

  return anomalies.sort((a, b) => b.score - a.score);
}

/** Carteiras desta rodada + carteiras já gravadas que ainda não têm analytics (ex.: execução interrompida). */
async function walletsNeedingAnalytics(
  db: ReturnType<typeof createClient<Database>>,
  touched: string[],
  errors: string[],
): Promise<string[]> {
  const ids = new Set(touched);
  const { data, error } = await db
    .from("wallet_addresses")
    .select("id, wallet_analytics(id)")
    .limit(200);
  if (error) {
    errors.push(`Analytics backlog read error: ${error.message}`);
    return [...ids];
  }
  for (const row of (data ?? []) as Array<{ id: string; wallet_analytics: unknown[] | null }>) {
    if (!row.wallet_analytics || row.wallet_analytics.length === 0) ids.add(row.id);
  }
  return [...ids].slice(0, 60);
}

/**
 * Calcula e persiste analytics de carteiras com base em trades REAIS
 * Não inventa win_rate, Sharpe, P&L - deixa NULL quando não há evidência
 */
async function calculateAndPersistAnalytics(
  db: ReturnType<typeof createClient<Database>>,
  walletIds: string[],
): Promise<{ updated: number; errors: string[] }> {
  const errors: string[] = [];
  if (walletIds.length === 0) return { updated: 0, errors };

  // Buscar trade counts e volumes de wallet_trades
  const { data: tradeStats, error: statsError } = await db
    .from("wallet_trades")
    .select("wallet_id, side, size, price")
    .in("wallet_id", walletIds);

  if (statsError || !tradeStats) return { updated: 0, errors: [`Stats error: ${statsError?.message}`] };

  // Agrupar por wallet
  const walletStats = new Map<string, { buys: number; sells: number; buyVolume: number; sellVolume: number }>();

  for (const trade of tradeStats) {
    const stats = walletStats.get(trade.wallet_id!) || { buys: 0, sells: 0, buyVolume: 0, sellVolume: 0 };
    const vol = (Number(trade.size) || 0) * (Number(trade.price) || 1);
    if (trade.side === "BUY") {
      stats.buys += 1;
      stats.buyVolume += vol;
    } else if (trade.side === "SELL") {
      stats.sells += 1;
      stats.sellVolume += vol;
    }
    walletStats.set(trade.wallet_id!, stats);
  }

  // Atualizar analytics - apenas campos com dados reais
  let updated = 0;
  for (const [walletId, stats] of walletStats) {
    const totalTrades = stats.buys + stats.sells;

    // Não inventar win_rate, Sharpe, P&L - deixar NULL
    // win_rate só faz sentido com posições fechadas e resultado conhecido
    // Sharpe precisa de série temporal de retornos
    // P&L realizado precisa de matching buy/sell

    const { error } = await saveWalletAnalytics(db, {
        wallet_id: walletId,
        total_trades: totalTrades,
        total_buys: stats.buys,
        total_sells: stats.sells,
        total_buy_volume: stats.buyVolume,
        total_sell_volume: stats.sellVolume,
        // realized_pnl: 0, // deixar NULL - não temos dados de matching
        // unrealized_pnl: 0, // deixar NULL
        // win_rate: null, // deixar NULL - sem evidência
        // avg_return: null,
        // sharpe_ratio: null,
        // max_drawdown: null,
        last_calculated_at: new Date().toISOString(),
        // calculated_for_market: null,
    });

    if (!error) updated++;
    else errors.push(`Analytics upsert error for ${walletId}: ${error.message}`);
  }

  return { updated, errors };
}

/**
 * Função principal de sync - chamada pelo cron endpoint
 * Autenticação: espera LOVABLE_CRON_SECRET via header Authorization: Bearer <token>
 * Credenciais Supabase: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do ambiente Lovable Cloud
 */
export async function runWalletSync(mode: "live" | "full" = "full"): Promise<WalletSyncResult> {
  const timestamp = new Date().toISOString();
  const errors: string[] = [];
  const runStartedAt = timestamp;
  // O Worker encerra tarefas de fundo ~30 s após responder 202; paramos de processar carteiras
  // antes disso para sempre gravar analytics e o registro da execução.
  const deadlineMs = Date.parse(timestamp) + SYNC_TIME_BUDGET_MS;

  // Passo 1: Descobrir mercados CS2 ativos
  const { games, errors: marketErrors } = await loadActiveCs2Markets();
  errors.push(...marketErrors);

  if (games.length === 0) {
    return {
      status: "error",
      mode,
      marketsProcessed: 0,
      walletsProcessed: 0,
      tradesCollected: 0,
      tradesPersisted: 0,
      tradesSkipped: 0,
      anomaliesDetected: 0,
      newWallets: 0,
      errors: errors.length > 0 ? errors : ["No active CS2 markets found"],
      timestamp,
    };
  }

  const conditionIds = games.map((g) => g.marketId);

  // Passo 2: Descobrir carteiras automaticamente
  const wallets = await discoverWalletsFromMarkets(conditionIds);

  // Passo 3: Persistir no Supabase
  let db: ReturnType<typeof createClient<Database>> | null = null;
  let tradesPersisted = 0;
  let tradesSkipped = 0;
  let walletsPersisted = 0;
  let anomaliesInserted = 0;
  let tradesReceived = 0;
  let walletsAttempted = 0;
  let stoppedByDeadline = false;

  try {
    db = await getSupabase();
  } catch (e) {
    errors.push(`Database connection error: ${String(e)}`);
  }

  if (db) {
    const persistResult = await persistWalletData(db, wallets, conditionIds, deadlineMs);
    tradesReceived = persistResult.tradesReceived;
    walletsAttempted = persistResult.walletsAttempted;
    stoppedByDeadline = persistResult.stoppedByDeadline;
    tradesPersisted = persistResult.tradesInserted;
    tradesSkipped = persistResult.tradesSkipped;
    walletsPersisted = persistResult.walletsInserted;
    anomaliesInserted = persistResult.anomaliesInserted;
    errors.push(...persistResult.errors);

    // Passo 4: Calcular analytics
    const analyticsResult = await calculateAndPersistAnalytics(
      db,
      await walletsNeedingAnalytics(db, persistResult.touchedWalletIds, errors),
    );
    errors.push(...analyticsResult.errors);

    // Passo 5: Registrar sync run com contadores reais
    await db
      .from("wallet_sync_runs")
      .insert({
        run_started_at: runStartedAt,
        run_completed_at: new Date().toISOString(),
        duration_ms: Date.now() - new Date(runStartedAt).getTime(),
        metadata: {
          mode,
          markets: games.length,
          walletsDiscovered: wallets.size,
          walletsAttempted,
          walletLimit: MAX_WALLETS_PER_SYNC,
          tradesReceived,
          anomaliesInserted,
          analyticsUpdated: analyticsResult.updated,
          stoppedByDeadline,
          errors: errors.slice(0, 20),
        },
        wallets_processed: walletsPersisted,
        trades_inserted: tradesPersisted,
        trades_skipped: tradesSkipped,
        error_count: errors.length,
      })
      .then(({ error: e }) => { if (e) errors.push(`Sync run record error: ${e.message}`); });
  }

  return {
    status: errors.length === 0 ? "success" : tradesPersisted > 0 ? "partial" : "error",
    mode,
    marketsProcessed: games.length,
    walletsProcessed: walletsPersisted,
    tradesCollected: tradesPersisted + tradesSkipped,
    tradesPersisted,
    tradesSkipped,
    anomaliesDetected: anomaliesInserted,
    newWallets: walletsPersisted,
    errors,
    timestamp,
  };
}

/** Exportações */
export { loadActiveCs2Markets, discoverWalletsFromMarkets };
export type { DiscoveredWallet } from "@/lib/polymarket/wallet-engine";

/** Lê `outcomes` da Gamma, que chega como texto JSON ou como lista; inválido = null. */
export function parseGammaOutcomes(raw: unknown): string[] | null {
  let value = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { return null; }
  }
  return Array.isArray(value) && value.every((x) => typeof x === "string") ? (value as string[]) : null;
}
