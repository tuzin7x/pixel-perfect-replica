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
import type { DiscoveredWallet } from "@/lib/polymarket/wallet-engine";
import type { Json } from "@/integrations/supabase/types";
import {
  fetchTradesByWallet,
  fetchTradesByCondition,
  type EngineTrade,
} from "@/lib/polymarket/wallet-engine";
import { calculateAnomalyScore } from "@/lib/pro-terminal-readers";
import { conditionKey } from "@/lib/terminal-market-links";
import { isSeriesWinnerMarket } from "@/lib/polymarket/market-data";
import type { Database } from "@/integrations/supabase/types";
import { createClient } from "@supabase/supabase-js";

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("Orçamento da sincronização esgotado; execução incompleta.");
  return remaining;
}

/** Bound the whole read, including response bodies; no retries/pages may outlive this round. */
async function withinBudget<T>(work: PromiseLike<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Orçamento da sincronização esgotado; execução incompleta.")),
          remainingMs(deadline),
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function boundedQuery<T>(query: T, deadline: number): T {
  return (query as any).abortSignal(AbortSignal.timeout(Math.max(1, remainingMs(deadline))));
}

function providerConfig(deadline: number): WalletEngineConfig {
  return { timeoutMs: Math.min(10_000, remainingMs(deadline)), maxPages: 1, retryAttempts: 1 };
}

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

type WalletMarketCandidate = { game: PolymarketCatalogGame; volume: number; series: boolean };

/** Rank the finite discovery budget before querying trades. A repeated condition gets one slot. */
export function prioritizeWalletMarkets(candidates: readonly WalletMarketCandidate[]) {
  const ranked = candidates
    .filter(({ volume }) => Number.isFinite(volume) && volume > 0)
    .sort((a, b) => b.volume - a.volume || Number(b.series) - Number(a.series));
  const distinct = new Map<string, WalletMarketCandidate>();
  for (const candidate of ranked) {
    const { game } = candidate;
    const id = conditionKey(game.marketId);
    if (!distinct.has(id)) distinct.set(id, { ...candidate, game: { ...game, marketId: id } });
  }
  // Keep the collection's volume-based scope. Prioritize within it for the discovery calls.
  return [...distinct.values()]
    .slice(0, 20)
    .sort((a, b) => Number(b.series) - Number(a.series))
    .map(({ game }) => game);
}

/**
 * Descobre mercados CS2 ativos usando a API Gamma
 */
async function loadActiveCs2Markets(
  horizonDays = 7,
  deadline = Date.now() + SYNC_TIME_BUDGET_MS,
): Promise<{
  games: PolymarketCatalogGame[];
  errors: string[];
}> {
  const errors: string[] = [];

  try {
    const response = await withinBudget(
      fetch(
        `https://gamma-api.polymarket.com/events?series_id=10310&active=true&closed=false&order=startDate&ascending=false&limit=50`,
        {
          headers: { "User-Agent": "7x-Wallet-Sync/1.0" },
          signal: AbortSignal.timeout(remainingMs(deadline)),
        },
      ),
      deadline,
    );

    if (!response.ok) {
      throw new Error(`Gamma API error: ${response.status}`);
    }

    const events = (await withinBudget(response.json(), deadline)) as any[];
    if (!Array.isArray(events)) throw new Error("Resposta inválida da Gamma.");

    // Extrair markets válidos
    const candidates: WalletMarketCandidate[] = [];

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
              candidates.push({
                volume: Number(market.volume),
                series: isSeriesWinnerMarket(market),
                game: {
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
                },
              });
            }
          }
        }
      }
    }

    // Mercados com negociação primeiro: a Gamma ordena por data e os primeiros são jogos futuros
    // sem nenhum trade, o que fazia a descoberta (5 primeiros mercados) voltar vazia.
    return { games: prioritizeWalletMarkets(candidates), errors };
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
export const MAX_MARKETS_PER_SYNC = 5;
/** Orçamento total da coleta/analytics; a conclusão do registro tem mais 2 s de margem. */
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

/** Stable evidence identity permits append-only retries without a schema change.
 * Windows with additional trades are separate observations and may overlap.
 */
async function anomalyEvidenceId(
  walletId: string,
  conditionId: string,
  anomalyType: string,
  evidenceKeys: string[],
): Promise<string> {
  const input = JSON.stringify([
    "wallet-anomaly-v1",
    walletId,
    conditionId,
    anomalyType,
    [...evidenceKeys].sort(),
  ]);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)),
  );
  // UUIDv8 carries our application-defined SHA-256 fingerprint; the PK is the idempotency guard.
  digest[6] = (digest[6]! & 0x0f) | 0x80;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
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
  conditionIds: string[],
  errors: string[] = [],
  deadline = Date.now() + SYNC_TIME_BUDGET_MS,
  progress = { marketsProcessed: 0 },
): Promise<Map<string, DiscoveredWallet>> {
  const wallets = new Map<string, DiscoveredWallet>();

  if (conditionIds.length > MAX_MARKETS_PER_SYNC)
    errors.push(`Limite de ${MAX_MARKETS_PER_SYNC} mercados na descoberta; há mercados pendentes.`);
  for (const conditionId of conditionIds.slice(0, MAX_MARKETS_PER_SYNC)) {
    if (Date.now() >= deadline) {
      errors.push("Orçamento esgotado durante a descoberta; mercados pendentes.");
      break;
    }
    try {
      progress.marketsProcessed++;
      const result = await withinBudget(
        fetchTradesByCondition(conditionId, providerConfig(deadline)),
        deadline,
      );
      if (result.hasMore)
        errors.push(
          `Descoberta limitada a uma página no mercado ${conditionId}; há dados pendentes.`,
        );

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
              source_id: trade.source_id ?? "polymarket-data-api-v2",
              source_url:
                trade.source_url ??
                `https://data-api.polymarket.com/v2/trades?condition=${conditionId}`,
              fetched_at: trade.fetched_at ?? new Date().toISOString(),
            },
          });
        }

        const existing = wallets.get(walletAddr)!;
        existing.tradeCount += 1;
        if (Date.parse(trade.timestamp) < Date.parse(existing.firstSeenAt))
          existing.firstSeenAt = trade.timestamp;
        if (Date.parse(trade.timestamp) > Date.parse(existing.lastSeenAt))
          existing.lastSeenAt = trade.timestamp;
      }
    } catch (e) {
      errors.push(`Falha ao descobrir carteiras do mercado ${conditionId}: ${String(e)}`);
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
  wallets: Map<string, DiscoveredWallet | null>,
  conditionIds: string[],
  deadlineMs: number = Number.POSITIVE_INFINITY,
): Promise<{
  walletsAttempted: number;
  tradesReceived: number;
  stoppedByDeadline: boolean;
  touchedWalletIds: string[];
  walletsInserted: number;
  walletsExisting: number;
  tradesInserted: number;
  tradesSkipped: number;
  anomaliesInserted: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let walletsInserted = 0;
  let walletsExisting = 0;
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
      const observation = wallets.get(walletAddr);
      if (
        observation &&
        (!Number.isFinite(Date.parse(observation.firstSeenAt)) ||
          !Number.isFinite(Date.parse(observation.lastSeenAt)))
      ) {
        errors.push(`Carteira descoberta sem horário de atividade válido: ${walletAddr}`);
        continue;
      }
      // Discovery owns only the first insertion. A conflict must never reset a manual watch/source.
      const { data: insertedWallet, error: walletError } = await boundedQuery(
        db
          .from("wallet_addresses")
          .upsert(
            {
              address: walletAddr,
              source: "discovered",
              is_watched: false,
              ...(observation
                ? {
                    first_observed_at: observation.firstSeenAt,
                    last_activity_at: observation.lastSeenAt,
                    metadata: { ...observation.provenance },
                  }
                : {}),
            },
            { onConflict: "address", ignoreDuplicates: true },
          )
          .select("id, address")
          .maybeSingle(),
        deadlineMs,
      );

      if (walletError) {
        errors.push(`Wallet upsert error: ${walletError.message}`);
        continue;
      }

      let walletRow = insertedWallet;
      if (insertedWallet) walletsInserted++;
      else {
        const existingWallet = await boundedQuery(
          db.from("wallet_addresses").select("id,address").eq("address", walletAddr).maybeSingle(),
          deadlineMs,
        );
        if (existingWallet.error) {
          errors.push(`Wallet lookup error: ${existingWallet.error.message}`);
          continue;
        }
        walletRow = existingWallet.data;
        if (walletRow) walletsExisting++;
      }
      const walletId = walletRow?.id;
      if (!walletId) {
        errors.push(`Failed to get wallet ID for ${walletAddr}`);
        continue;
      }

      // 2. Buscar trades para esta carteira
      let tradesByWallet;
      try {
        tradesByWallet = await withinBudget(
          fetchTradesByWallet(walletAddr, providerConfig(deadlineMs)),
          deadlineMs,
        );
        if (tradesByWallet.hasMore)
          errors.push(
            `Coleta limitada a uma página da carteira ${walletAddr}; há dados pendentes.`,
          );
      } catch (e) {
        errors.push(`Trade fetch error for ${walletAddr}: ${String(e)}`);
        continue;
      }

      // 3. Inserir trades com wallet_id real, em lote. wallet_trades é imutável (sem UPDATE) e o
      // índice único usa expressões, então a deduplicação é feita antes: lemos as chaves já gravadas
      // desta carteira e inserimos só as novas numa única requisição.
      const cs2Trades = tradesByWallet.items.filter((t) => cs2Conditions.has(t.condition_id));
      tradesReceived += cs2Trades.length;
      const persistedKeys = new Set<string>();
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
          metadata: {
            source_id: trade.source_id ?? "polymarket-data-api-v2",
            source_url:
              trade.source_url ?? `https://data-api.polymarket.com/v2/trades?user=${walletAddr}`,
            fetched_at: trade.fetched_at ?? new Date().toISOString(),
          },
          token_id: trade.token_id || null,
          block_number: trade.block_number || null,
          log_index: trade.log_index ?? null,
          fee: trade.fee || null,
          observed_latency_ms: trade.observedLatencyMs ?? null,
        }));

        const { data: existing, error: existingError } = await boundedQuery(
          db
            .from("wallet_trades")
            .select(
              "transaction_hash, condition_id, wallet_id, token_id, side, outcome_index, size, price, timestamp, log_index",
            )
            .eq("wallet_id", walletId)
            .in("transaction_hash", [...new Set(payloads.map((t) => t.transaction_hash))]),
          deadlineMs,
        );
        if (existingError) {
          errors.push(`Trade lookup error for ${walletAddr}: ${existingError.message}`);
          continue;
        }
        const { fresh, duplicates } = splitNewWalletTrades(payloads, existing ?? []);
        for (const row of existing ?? []) persistedKeys.add(walletTradeKey(row));
        tradesSkipped += duplicates;

        if (fresh.length > 0) {
          const { error: batchError } = await boundedQuery(
            db.from("wallet_trades").insert(fresh),
            deadlineMs,
          );
          if (!batchError) {
            tradesInserted += fresh.length;
            for (const row of fresh) persistedKeys.add(walletTradeKey(row));
          } else if (batchError.code === "23505") {
            // Corrida com outra gravação: cai para linha a linha, duplicata = idempotência.
            for (const row of fresh) {
              const { error: rowError } = await boundedQuery(
                db.from("wallet_trades").insert(row),
                deadlineMs,
              );
              if (!rowError) {
                tradesInserted++;
                persistedKeys.add(walletTradeKey(row));
              } else if (rowError.code === "23505") {
                tradesSkipped++;
                // A unique conflict alone does not establish which row exists: confirm the fingerprint.
                const confirmed = await boundedQuery(
                  db
                    .from("wallet_trades")
                    .select(
                      "transaction_hash,condition_id,wallet_id,token_id,side,outcome_index,size,price,timestamp,log_index",
                    )
                    .eq("wallet_id", walletId)
                    .eq("transaction_hash", row.transaction_hash),
                  deadlineMs,
                );
                if (confirmed.error)
                  errors.push(`Trade conflict lookup error: ${confirmed.error.message}`);
                else
                  for (const stored of confirmed.data ?? [])
                    persistedKeys.add(walletTradeKey(stored));
              } else
                errors.push(`Trade insert error: ${rowError.message} (code: ${rowError.code})`);
            }
          } else {
            errors.push(`Trade insert error: ${batchError.message} (code: ${batchError.code})`);
          }
        }
      }
      touchedWalletIds.push(walletId);

      // Rebuild only from confirmed ledger evidence in the provider's current window.
      // A stable ID makes a replay harmless and recovers an earlier failed anomaly insertion.
      const persistedTrades = cs2Trades
        .filter((trade) => {
          const key = walletTradeKey({
            ...trade,
            wallet_id: walletId,
            token_id: trade.token_id || null,
            log_index: trade.log_index ?? null,
          });
          if (!persistedKeys.has(key)) return false;
          persistedKeys.delete(key);
          return true;
        })
        .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      const latestActivity = persistedTrades[persistedTrades.length - 1]?.timestamp;
      if (latestActivity) {
        const activity = await boundedQuery(
          db
            .from("wallet_addresses")
            .update({ last_activity_at: latestActivity })
            .eq("id", walletId)
            .lt("last_activity_at", latestActivity),
          deadlineMs,
        );
        if (activity.error)
          errors.push(`Wallet activity update error for ${walletAddr}: ${activity.error.message}`);
      }
      if (persistedTrades.length >= 2) {
        try {
          const anomalies = await analyzeTradesForAnomalies(persistedTrades, walletId);
          if (anomalies.length > 0) {
            const rows = await Promise.all(
              anomalies.map(async (anomaly) => ({
                id: await anomalyEvidenceId(
                  walletId,
                  anomaly.conditionId,
                  anomaly.anomalyType,
                  persistedTrades
                    .filter((trade) => trade.condition_id === anomaly.conditionId)
                    .map((trade) =>
                      walletTradeKey({
                        ...trade,
                        wallet_id: walletId,
                        token_id: trade.token_id || null,
                        log_index: trade.log_index ?? null,
                      }),
                    ),
                ),
                wallet_id: walletId,
                condition_id: anomaly.conditionId,
                match_id: null, // match_id seria preenchido via match_market_links se necessário
                anomaly_type: anomaly.anomalyType,
                score: anomaly.score,
                details: anomaly.details as Json,
              })),
            );
            const { data: inserted, error: anomalyError } = await boundedQuery(
              db
                .from("trade_anomalies")
                .upsert(rows, { onConflict: "id", ignoreDuplicates: true })
                .select("id"),
              deadlineMs,
            );
            if (!anomalyError) anomaliesInserted += inserted?.length ?? 0;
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
    walletsExisting,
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
  walletId: string,
): Promise<
  Array<{
    walletId: string;
    conditionId: string;
    anomalyType: string;
    score: number;
    details: unknown;
  }>
> {
  const anomalies: Array<{
    walletId: string;
    conditionId: string;
    anomalyType: string;
    score: number;
    details: unknown;
  }> = [];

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
    const tradesPerHour =
      timeWindowMs > 0 ? tradeList.length / (timeWindowMs / 3600000) : tradeList.length;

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
          firstTradeAt: tradeList[0]!.timestamp,
          lastTradeAt: tradeList[tradeList.length - 1]!.timestamp,
          transactionHashes: [...new Set(tradeList.map((t) => t.transaction_hash))],
          evidenceScope: "current_provider_window",
          overlappingWindowsPossible: true,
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
  deadline: number,
): Promise<string[]> {
  const ids = new Set(touched);
  const { data, error } = await boundedQuery(
    db
      .from("wallet_addresses")
      .select("id, wallet_analytics(id,calculated_for_market)")
      .order("id", { ascending: true })
      .limit(200),
    deadline,
  );
  if (error) {
    errors.push(`Analytics backlog read error: ${error.message}`);
    return [...ids];
  }
  for (const row of (data ?? []) as Array<{
    id: string;
    wallet_analytics: Array<{ calculated_for_market?: string | null }> | null;
  }>) {
    if (!row.wallet_analytics?.some((analytics) => analytics.calculated_for_market == null))
      ids.add(row.id);
  }
  return [...ids].slice(0, 60);
}

/**
 * Calcula e persiste analytics de carteiras com base em trades REAIS
 * Não calcula win_rate, Sharpe ou P&L; preserva medições existentes.
 * O writer inicializa métricas ausentes como NULL somente na criação.
 */
async function calculateAndPersistAnalytics(
  db: ReturnType<typeof createClient<Database>>,
  walletIds: string[],
  deadline: number,
): Promise<{ updated: number; errors: string[] }> {
  const errors: string[] = [];
  if (walletIds.length === 0) return { updated: 0, errors };

  // Aggregate only after a complete keyset read. A partial page is never a wallet total.
  const tradeStats: Array<{
    id: string;
    wallet_id: string | null;
    side: string;
    size: number;
    price: number;
    value_usd: number | null;
  }> = [];
  let cursor: string | null = null;
  try {
    for (;;) {
      let query = db
        .from("wallet_trades")
        .select("id,wallet_id,side,size,price,value_usd")
        .in("wallet_id", walletIds)
        .order("id", { ascending: true })
        .limit(500);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await boundedQuery(query, deadline);
      if (error) throw error;
      if (!data?.length) break;
      const last = data[data.length - 1]!.id;
      if (cursor !== null && last <= cursor) throw new Error("Cursor de analytics não avançou.");
      tradeStats.push(...data);
      if (tradeStats.length > 20_000)
        throw new Error(
          "Analytics excede o limite de 20.000 trades; nenhum total parcial foi salvo.",
        );
      cursor = last;
    }
  } catch (error) {
    return { updated: 0, errors: [`Stats error: ${String(error)}`] };
  }

  // Agrupar por wallet
  const walletStats = new Map<
    string,
    { buys: number; sells: number; buyVolume: number; sellVolume: number }
  >();

  for (const id of walletIds)
    walletStats.set(id, { buys: 0, sells: 0, buyVolume: 0, sellVolume: 0 });
  for (const trade of tradeStats) {
    if (!trade.wallet_id) continue;
    const stats = walletStats.get(trade.wallet_id)!;
    const vol =
      trade.value_usd == null ? Number(trade.size) * Number(trade.price) : Number(trade.value_usd);
    if (!Number.isFinite(vol) || vol < 0 || !["BUY", "SELL"].includes(trade.side))
      return {
        updated: 0,
        errors: ["Analytics contém trade inválido; nenhum total parcial foi salvo."],
      };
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
    if (Date.now() >= deadline) {
      errors.push("Orçamento esgotado ao salvar analytics; carteiras pendentes.");
      break;
    }
    const totalTrades = stats.buys + stats.sells;

    // Omitir métricas não calculadas preserva medições reais de outros escritores.
    // win_rate só faz sentido com posições fechadas e resultado conhecido
    // Sharpe precisa de série temporal de retornos
    // P&L realizado precisa de matching buy/sell

    const { error } = await saveWalletAnalytics(
      db,
      {
        wallet_id: walletId,
        total_trades: totalTrades,
        total_buys: stats.buys,
        total_sells: stats.sells,
        total_buy_volume: stats.buyVolume,
        total_sell_volume: stats.sellVolume,
        last_calculated_at: new Date().toISOString(),
        calculated_for_market: null,
      },
      AbortSignal.timeout(Math.max(1, remainingMs(deadline))),
    );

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
  const deadline = Date.parse(timestamp) + SYNC_TIME_BUDGET_MS;
  const errors: string[] = [];
  const result: WalletSyncResult = {
    status: "error",
    mode,
    marketsProcessed: 0,
    walletsProcessed: 0,
    tradesCollected: 0,
    tradesPersisted: 0,
    tradesSkipped: 0,
    anomaliesDetected: 0,
    newWallets: 0,
    errors,
    timestamp,
  };
  let db: Awaited<ReturnType<typeof getSupabase>> | null = null;
  let runId: string | null = null;
  let marketsAvailable = 0,
    walletsDiscovered = 0,
    analyticsUpdated = 0;
  let stoppedByDeadline = false;
  try {
    db = await getSupabase();
    // Record the start before provider requests so an interrupted worker remains visibly unfinished.
    const start = await boundedQuery(
      db
        .from("wallet_sync_runs")
        .insert({ run_started_at: timestamp, metadata: { mode, status: "running" } })
        .select("id")
        .single(),
      deadline,
    );
    if (start.error || !start.data)
      throw new Error(`Falha ao registrar início: ${start.error?.message ?? "sem ID"}`);
    runId = start.data.id;
    const { games, errors: marketErrors } = await loadActiveCs2Markets(7, deadline);
    errors.push(...marketErrors);
    marketsAvailable = games.length;
    if (!games.length) {
      if (!errors.length) errors.push("Nenhum mercado CS2 ativo encontrado.");
    } else {
      const conditionIds = games.map((g) => g.marketId);
      // Watched identities are collected even when they are absent from discovery's sample.
      // Read one extra row so the watchlist limit cannot silently look complete.
      const watched = await boundedQuery(
        db
          .from("wallet_addresses")
          .select("address")
          .eq("is_watched", true)
          .order("last_activity_at", { ascending: true })
          .limit(MAX_WALLETS_PER_SYNC + 1),
        deadline,
      );
      if (watched.error) errors.push(`Watchlist read error: ${watched.error.message}`);
      if ((watched.data?.length ?? 0) > MAX_WALLETS_PER_SYNC)
        errors.push(
          `Limite de ${MAX_WALLETS_PER_SYNC} carteiras acompanhadas; há carteiras pendentes.`,
        );
      const progress = { marketsProcessed: 0 };
      const discovered = await discoverWalletsFromMarkets(conditionIds, errors, deadline, progress);
      const wallets = new Map<string, DiscoveredWallet | null>();
      for (const row of watched.data ?? [])
        wallets.set(row.address, discovered.get(row.address) ?? null);
      for (const [address, observation] of discovered) wallets.set(address, observation);
      result.marketsProcessed = progress.marketsProcessed;
      walletsDiscovered = discovered.size;
      const persisted = await persistWalletData(db, wallets, conditionIds, deadline);
      result.walletsProcessed = persisted.walletsInserted + persisted.walletsExisting;
      result.newWallets = persisted.walletsInserted;
      result.tradesCollected = persisted.tradesReceived;
      result.tradesPersisted = persisted.tradesInserted;
      result.tradesSkipped = persisted.tradesSkipped;
      result.anomaliesDetected = persisted.anomaliesInserted;
      errors.push(...persisted.errors);
      stoppedByDeadline = persisted.stoppedByDeadline || Date.now() >= deadline;
      if (stoppedByDeadline) errors.push("Orçamento esgotado; a sincronização ficou incompleta.");
      if (wallets.size > persisted.walletsAttempted && !stoppedByDeadline)
        errors.push(
          `Limite de ${MAX_WALLETS_PER_SYNC} carteiras atingido; há carteiras pendentes.`,
        );
      if (!stoppedByDeadline) {
        const analytics = await calculateAndPersistAnalytics(
          db,
          await walletsNeedingAnalytics(db, persisted.touchedWalletIds, errors, deadline),
          deadline,
        );
        analyticsUpdated = analytics.updated;
        errors.push(...analytics.errors);
      }
    }
  } catch (error) {
    stoppedByDeadline ||= Date.now() >= deadline;
    errors.push(String(error));
  }
  result.status = errors.length
    ? result.tradesPersisted > 0 || result.walletsProcessed > 0
      ? "partial"
      : "error"
    : "success";
  if (db && runId) {
    try {
      const { error } = await boundedQuery(
        db
          .from("wallet_sync_runs")
          .update({
            run_completed_at: new Date().toISOString(),
            duration_ms: Date.now() - Date.parse(timestamp),
            wallets_processed: result.walletsProcessed,
            trades_inserted: result.tradesPersisted,
            trades_skipped: result.tradesSkipped,
            error_count: errors.length,
            metadata: {
              mode,
              status: result.status,
              marketsAvailable,
              marketsProcessed: result.marketsProcessed,
              walletsDiscovered,
              walletLimit: MAX_WALLETS_PER_SYNC,
              tradesReceived: result.tradesCollected,
              anomaliesInserted: result.anomaliesDetected,
              analyticsUpdated,
              stoppedByDeadline,
              errors: errors.slice(0, 20),
            },
          })
          .eq("id", runId),
        Date.now() + 2_000,
      );
      if (error) throw error;
    } catch (error) {
      errors.push(`Falha ao concluir registro da sincronização: ${String(error)}`);
      result.status =
        result.tradesPersisted > 0 || result.walletsProcessed > 0 ? "partial" : "error";
    }
  }
  return result;
}

/** Exportações */
export { loadActiveCs2Markets, discoverWalletsFromMarkets };
export type { DiscoveredWallet } from "@/lib/polymarket/wallet-engine";

/** Lê `outcomes` da Gamma, que chega como texto JSON ou como lista; inválido = null. */
export function parseGammaOutcomes(raw: unknown): string[] | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return Array.isArray(value) && value.every((x) => typeof x === "string")
    ? (value as string[])
    : null;
}
