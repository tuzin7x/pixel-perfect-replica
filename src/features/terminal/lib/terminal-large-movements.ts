import { conditionKey } from "@/lib/terminal-market-links";
import { terminalNumber } from "@/lib/pro-terminal-view";
import { observedFillIntensities, type FillIntensity } from "@/features/terminal/lib/terminal-fill-intensity";

export const DEFAULT_LARGE_TRADE_USD = 1000;
export type LargeWalletTrade = {
  id: string;
  wallet_id: string | null;
  condition_id: string;
  outcome_index?: number | null;
  outcome?: string | null;
  side: string;
  value_usd?: unknown;
  size?: unknown;
  price?: unknown;
  timestamp: string;
  received_at?: string | null;
  created_at?: string | null;
};
export type LargeMovement = {
  id: string;
  kind:
    | "large-buy"
    | "large-sell"
    | "accumulated-entry"
    | "side-switch"
    | "burst"
    | "correlated"
    | "price-move"
    | "context-sell"
    | "trailing-buy"
    | "exposure-change";
  conditionId: string;
  walletIds: string[];
  at: string;
  valueUsd: number;
  tradeIds: string[];
  coverage: "trades" | "price" | "sport";
  detail?: string;
  intensity?: FillIntensity;
  walletIntensity?: FillIntensity;
  historicalDeviation?: {
    version: "contextual-fill-v1";
    context: "price" | "sport";
    contextMovementId: string;
    availableAt: string;
    peers: FillIntensity;
  };
};
export type LargeMovementContext = {
  conditionId: string;
  outcomeIndex: number;
  at: string;
  knownAt: string;
  source: string;
} & (
  | { kind: "price"; midpoint: number }
  | { kind: "sports"; state: "trailing" | "leading" | "tied"; changed: boolean }
);
export type LargeMovementAnalysis = {
  /** Only qualifying wallets. peakEntryUsd is a maximum within ONE condition. */
  wallets: Map<string, { largestTradeUsd: number; peakEntryUsd: number; lastAt: string }>;
  qualifyingPairs: Set<string>;
  movements: LargeMovement[];
};

const WINDOW_MS = 5 * 60_000;
const CORRELATION_MS = 60_000;
const PRICE_MOVE = 0.05;
const EPS = 1e-8;
// Same ceiling as the server readers (40 000 fills, 2026-11-23: 11 600 fills in 24 h broke the 10 000 cap).
const MAX_ROWS = 40_000;
const MAX_CONTEXT = 80_000;
const MAX_EVIDENCE = 100_000;
const MAX_USD = Number.MAX_SAFE_INTEGER / 100;
const textOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const iso = (at: number) => new Date(at).toISOString();
const outcomeIndex = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 255;
const validPrice = (value: number | null): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1;
const condition = (value: string) => {
  const id = conditionKey(value);
  return /^0x[0-9a-f]{64}$/.test(id) ? id : null;
};

export function normalizeLargeTradeThreshold(value: unknown): number {
  const n = terminalNumber(value);
  const cents = n != null && n > 0 && n <= MAX_USD ? Math.round((n + Number.EPSILON * n) * 100) : 0;
  return cents > 0 && Number.isSafeInteger(cents) ? cents / 100 : DEFAULT_LARGE_TRADE_USD;
}
export function largeWalletMarketKey(walletId: string, conditionId: string) {
  return JSON.stringify([walletId.trim(), conditionKey(conditionId)]);
}

type Trade = {
  id: string;
  wallet: string;
  condition: string;
  outcome: number | null;
  side: "BUY" | "SELL";
  usd: number;
  quantity: number | null;
  at: number;
  knownAt: number | null;
};
type Pair = {
  wallet: string;
  condition: string;
  rows: Trade[];
  barriers: number[];
  chronologyUnknown: boolean;
  largest: number;
  peak: number;
};
type Lot = { quantity: number; cost: number; buyCount: number; unit: number | null };
type Position = { lots: Lot[]; cursor: number };
type Episode = { rows: Trade[]; usd: number; first: Trade; last: Trade };
type Context = LargeMovementContext & { epoch: number; known: number; key: string };

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const current = map.get(key);
  if (current) current.push(value);
  else map.set(key, [value]);
}
function bound<T>(rows: readonly T[], value: number, get: (row: T) => number, strict = false) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (get(rows[middle]!) < value || (strict && get(rows[middle]!) === value)) lo = middle + 1;
    else hi = middle;
  }
  return lo;
}

function volume(row: LargeWalletTrade): { usd: number; quantity: number | null } | null {
  const stored = terminalNumber(row.value_usd),
    size = terminalNumber(row.size),
    price = terminalNumber(row.price);
  if (
    (row.value_usd != null && (stored == null || stored <= 0 || stored > MAX_USD)) ||
    (row.size != null && (size == null || size <= 0 || size > Number.MAX_SAFE_INTEGER)) ||
    (row.price != null && !validPrice(price))
  )
    return null;
  const product = size != null && price != null ? size * price : null;
  if (
    stored != null &&
    product != null &&
    Math.abs(stored - product) > Math.max(EPS, stored * 1e-9)
  )
    return null;
  const usd = stored ?? product;
  if (usd == null || !Number.isFinite(usd) || usd <= 0 || usd > MAX_USD) return null;
  const quantity = size ?? (price != null ? usd / price : null);
  if (
    quantity != null &&
    (!Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > Number.MAX_SAFE_INTEGER ||
      !validPrice(usd / quantity))
  )
    return null;
  return { usd, quantity };
}

/** Non-overlapping observed episodes, bounded from first to last fill. No claim
 * that these descriptive windows detect every possible sliding-window pattern.
 */
function episodes(rows: readonly Trade[], windowMs: number): Episode[] {
  const result: Episode[] = [];
  let current: Trade[] = [];
  const finish = () => {
    if (current.length)
      result.push({
        rows: current,
        usd: current.reduce((sum, row) => sum + row.usd, 0),
        first: current[0]!,
        last: current.at(-1)!,
      });
  };
  for (const row of rows) {
    if (current.length && row.at - current[0]!.at > windowMs) {
      finish();
      current = [];
    }
    current.push(row);
  }
  finish();
  return result;
}

/** Stored observations, not a complete inventory or a manipulation detector.
 * Individual USD fills remain usable without quantity/outcome. Open-cost
 * inference uses observed FIFO lots only and resets at an unknown sale.
 */
export function analyzeLargeMovements(
  trades: readonly LargeWalletTrade[],
  minimumUsd: number,
  asOf: number,
  context: readonly LargeMovementContext[] = [],
): LargeMovementAnalysis {
  if (!Number.isFinite(asOf))
    throw new RangeError("Corte temporal inválido para analisar movimentações.");
  if (trades.length > MAX_ROWS || context.length > MAX_CONTEXT)
    throw new RangeError("Recorte excede 40.000 operações ou 80.000 observações de contexto.");
  const minimum = normalizeLargeTradeThreshold(minimumUsd),
    meets = (amount: number) => amount + EPS >= minimum;
  const pairs = new Map<string, Pair>();
  const profiles = new Map<
    string,
    { largestTradeUsd: number; peakEntryUsd: number; lastAt: string }
  >();
  const byId = new Map<string, Trade>();
  const conflictingIds = new Set<string>();
  const invalidIds = new Set<string>();
  const pairFor = (wallet: string, market: string) => {
    const key = largeWalletMarketKey(wallet, market);
    let pair = pairs.get(key);
    if (!pair) {
      pair = {
        wallet,
        condition: market,
        rows: [],
        barriers: [],
        chronologyUnknown: false,
        largest: 0,
        peak: 0,
      };
      pairs.set(key, pair);
    }
    return pair;
  };
  for (const raw of trades) {
    const market = condition(raw.condition_id),
      wallet = typeof raw.wallet_id === "string" ? raw.wallet_id.trim() : "";
    if (
      !wallet ||
      wallet.length > 256 ||
      !market ||
      typeof raw.id !== "string" ||
      !raw.id ||
      raw.id.length > 256
    )
      continue;
    const at = Date.parse(raw.timestamp);
    if (at > asOf) continue;
    const pair = pairFor(wallet, market);
    if (!Number.isFinite(at)) {
      pair.chronologyUnknown = true;
      continue;
    }
    const received = raw.received_at == null ? null : Date.parse(raw.received_at);
    const created = raw.created_at == null ? null : Date.parse(raw.created_at);
    const times = [received, created];
    if (times.some((value) => value != null && value > asOf)) continue;
    if (times.some((value) => value != null && !(value >= at))) {
      if (raw.side !== "BUY") pair.barriers.push(at);
      continue;
    }
    const amount = volume(raw);
    if (!amount || (raw.side !== "BUY" && raw.side !== "SELL")) {
      if (raw.side !== "BUY") pair.barriers.push(at);
      invalidIds.add(raw.id);
      const previous = byId.get(raw.id);
      if (previous) {
        byId.delete(raw.id);
        pairFor(previous.wallet, previous.condition).barriers.push(previous.at);
      }
      continue;
    }
    const row: Trade = {
      id: raw.id,
      wallet,
      condition: market,
      outcome: outcomeIndex(raw.outcome_index) ? raw.outcome_index : null,
      side: raw.side,
      at,
      ...amount,
      knownAt: received != null && created != null ? Math.max(received, created) : null,
    };
    if (conflictingIds.has(row.id) || invalidIds.has(row.id)) {
      pair.barriers.push(at);
      continue;
    }
    const previous = byId.get(row.id);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(row)) {
        byId.delete(row.id);
        conflictingIds.add(row.id);
        pair.barriers.push(at);
        pairFor(previous.wallet, previous.condition).barriers.push(previous.at);
      }
    } else byId.set(row.id, row);
  }
  for (const row of byId.values()) {
    const pair = pairFor(row.wallet, row.condition);
    pair.rows.push(row);
    pair.largest = Math.max(pair.largest, row.usd);
    const profile = profiles.get(row.wallet) ?? {
      largestTradeUsd: 0,
      peakEntryUsd: 0,
      lastAt: iso(row.at),
    };
    profile.largestTradeUsd = Math.max(profile.largestTradeUsd, row.usd);
    if (row.at > Date.parse(profile.lastAt)) profile.lastAt = iso(row.at);
    profiles.set(row.wallet, profile);
  }
  const qualifyingPairs = new Set<string>();
  const movements = new Map<string, { value: LargeMovement; epoch: number }>();
  let evidenceCount = 0;
  const emit = (
    kind: LargeMovement["kind"],
    market: string,
    wallets: string[],
    at: number,
    valueUsd: number,
    ids: string[],
    coverage: LargeMovement["coverage"],
    detail: string,
    extra = "",
  ) => {
    const walletIds = [...new Set(wallets)].sort(textOrder),
      tradeIds = [...new Set(ids)].sort(textOrder);
    const id = `${kind}:${JSON.stringify([market, walletIds, tradeIds, extra])}`;
    if (movements.has(id)) return;
    evidenceCount += tradeIds.length;
    if (evidenceCount > MAX_EVIDENCE)
      throw new RangeError("Recorte gera evidências demais. Reduza o período da análise.");
    movements.set(id, {
      value: {
        id,
        kind,
        conditionId: market,
        walletIds,
        at: iso(at),
        valueUsd,
        tradeIds,
        coverage,
        detail,
      },
      epoch: at,
    });
  };

  for (const [key, pair] of pairs) {
    pair.rows.sort((a, b) => a.at - b.at || textOrder(a.id, b.id));
    if (meets(pair.largest)) qualifyingPairs.add(key);
    for (const row of pair.rows)
      if (meets(row.usd))
        emit(
          row.side === "BUY" ? "large-buy" : "large-sell",
          pair.condition,
          [pair.wallet],
          row.at,
          row.usd,
          [row.id],
          "trades",
          "Operação individual registrada no recorte observado.",
        );
    if (pair.chronologyUnknown) continue;
    const positions = new Map<number, Position>();
    let totalCost = 0,
      openBuys = 0;
    let cycleIds: string[] = [];
    const reset = () => {
      positions.clear();
      totalCost = 0;
      openBuys = 0;
      cycleIds = [];
    };
    const times = [...new Set([...pair.rows.map((row) => row.at), ...pair.barriers])].sort(
      (a, b) => a - b,
    );
    const byTime = new Map<number, Trade[]>();
    for (const row of pair.rows) pushTo(byTime, row.at, row);
    const barriers = new Set(pair.barriers);
    for (const at of times) {
      const batch = byTime.get(at) ?? [];
      if (barriers.has(at) || new Set(batch.map((row) => row.side)).size > 1) {
        reset();
        continue;
      }
      const before = totalCost;
      let certain = true;
      if (batch[0]?.side === "BUY") {
        const byOutcome = new Map<number, Trade[]>();
        for (const row of batch)
          if (row.outcome != null && row.quantity != null) pushTo(byOutcome, row.outcome, row);
        for (const [outcome, buys] of byOutcome) {
          const units = buys.map((row) => row.usd / row.quantity!);
          const lot = {
            quantity: buys.reduce((sum, row) => sum + row.quantity!, 0),
            cost: buys.reduce((sum, row) => sum + row.usd, 0),
            buyCount: buys.length,
            unit: units.every((unit) => unit === units[0]) ? units[0]! : null,
          };
          const position = positions.get(outcome) ?? { lots: [], cursor: 0 };
          position.lots.push(lot);
          positions.set(outcome, position);
          totalCost += lot.cost;
          openBuys += lot.buyCount;
          for (const row of buys) cycleIds.push(row.id);
        }
      } else {
        for (const row of batch) {
          if (row.outcome == null || row.quantity == null) {
            certain = false;
            break;
          }
          const position = positions.get(row.outcome);
          let remaining = row.quantity;
          while (remaining > EPS && position && position.cursor < position.lots.length) {
            const lot = position.lots[position.cursor]!;
            if (remaining + EPS >= lot.quantity) {
              remaining -= lot.quantity;
              totalCost -= lot.cost;
              openBuys -= lot.buyCount;
              position.cursor++;
            } else if (lot.unit == null) {
              certain = false;
              break;
            } else {
              const removed = (lot.cost * remaining) / lot.quantity;
              lot.cost -= removed;
              totalCost -= removed;
              lot.quantity -= remaining;
              remaining = 0;
            }
          }
          if (remaining > EPS) certain = false;
          if (!certain) break;
          cycleIds.push(row.id);
        }
      }
      if (!certain) reset();
      totalCost = Math.max(0, totalCost);
      const after = totalCost;
      pair.peak = Math.max(pair.peak, after);
      if (meets(after)) qualifyingPairs.add(key);
      if (
        !meets(before) &&
        meets(after) &&
        openBuys > 1 &&
        batch.every((row) => row.usd + EPS < minimum)
      )
        emit(
          "accumulated-entry",
          pair.condition,
          [pair.wallet],
          at,
          after,
          cycleIds,
          "trades",
          "Custo de compras ainda rastreadas no recorte observado, com vendas abatidas por FIFO. Não representa o saldo completo.",
        );
      if (certain && meets(Math.abs(after - before)))
        emit(
          "exposure-change",
          pair.condition,
          [pair.wallet],
          at,
          Math.abs(after - before),
          batch.map((row) => row.id),
          "trades",
          `Custo rastreado no recorte passou de US$ ${before.toFixed(2)} para US$ ${after.toFixed(2)}. Não comprova liquidação nem saldo completo.`,
        );
      if (after <= EPS) reset();
    }
  }

  const allEpisodes: Episode[] = [];
  for (const [key, pair] of pairs) {
    if (!qualifyingPairs.has(key)) continue;
    const directions = new Map<string, Trade[]>();
    for (const row of pair.rows)
      if (row.outcome != null) {
        const direction = `${row.outcome}:${row.side}`;
        pushTo(directions, direction, row);
      }
    for (const rows of directions.values())
      for (const episode of episodes(rows, WINDOW_MS)) {
        if (!meets(episode.usd)) continue;
        allEpisodes.push(episode);
        if (episode.rows.length >= 3)
          emit(
            "burst",
            pair.condition,
            [pair.wallet],
            episode.last.at,
            episode.usd,
            episode.rows.map((row) => row.id),
            "trades",
            "Três ou mais operações do mesmo lado e resultado em episódio observado de até 5 minutos. Sem conclusão estatística.",
          );
      }
    if (pair.chronologyUnknown) continue;
    let sells: Trade[] = [],
      buys: Trade[] = [];
    let sold = 0,
      bought = 0,
      switched = false;
    const resetSwitch = () => {
      sells = [];
      buys = [];
      sold = 0;
      bought = 0;
      switched = false;
    };
    const sides = new Map<number, number>();
    for (const row of pair.rows)
      sides.set(row.at, (sides.get(row.at) ?? 0) | (row.side === "BUY" ? 1 : 2));
    const barriers = [...pair.barriers].sort((a, b) => a - b);
    let barrierIndex = 0;
    for (const row of pair.rows) {
      while (barrierIndex < barriers.length && barriers[barrierIndex]! <= row.at) {
        resetSwitch();
        barrierIndex++;
      }
      if (sides.get(row.at) === 3) {
        resetSwitch();
        continue;
      }
      if (sells.length && row.at - sells[0]!.at > WINDOW_MS) resetSwitch();
      // CS2 winner markets are binary. An invalid/nonbinary outcome must never
      // be classified as an opposite side based only on different numeric IDs.
      if (row.outcome !== 0 && row.outcome !== 1) {
        resetSwitch();
        continue;
      }
      if (row.side === "SELL") {
        if (buys.length || (sells.length && sells[0]!.outcome !== row.outcome)) resetSwitch();
        sells.push(row);
        sold += row.usd;
      } else if (sells.length && (sells[0]?.outcome === 0 || sells[0]?.outcome === 1) &&
          sells[0]?.outcome !== row.outcome && row.at > (sells.at(-1)?.at ?? Infinity)) {
        if (buys.length && buys[0]!.outcome !== row.outcome) {
          resetSwitch();
          continue;
        }
        buys.push(row);
        bought += row.usd;
        if (!switched && meets(Math.min(sold, bought))) {
          emit(
            "side-switch",
            pair.condition,
            [pair.wallet],
            row.at,
            Math.min(sold, bought),
            [...sells, ...buys].map((trade) => trade.id),
            "trades",
            "Sequência observada de venda antes de compras de outro resultado na mesma condição, em até 5 minutos. Não comprova liquidação da posição anterior.",
          );
          switched = true;
        }
      } else resetSwitch();
    }
  }

  const correlations = new Map<string, Trade[]>();
  for (const row of byId.values())
    if (
      row.outcome != null &&
      qualifyingPairs.has(largeWalletMarketKey(row.wallet, row.condition))
    ) {
      const key = JSON.stringify([row.condition, row.outcome, row.side]);
      pushTo(correlations, key, row);
    }
  for (const rows of correlations.values())
    for (const episode of episodes(
      rows.sort((a, b) => a.at - b.at || textOrder(a.id, b.id)),
      CORRELATION_MS,
    )) {
      const contributions = new Map<string, number>();
      for (const row of episode.rows)
        contributions.set(row.wallet, (contributions.get(row.wallet) ?? 0) + row.usd);
      const wallets = [...contributions].filter(([, usd]) => meets(usd)).map(([wallet]) => wallet);
      if (wallets.length < 2) continue;
      const included = new Set(wallets);
      const selected = episode.rows.filter((row) => included.has(row.wallet));
      emit(
        "correlated",
        episode.first.condition,
        wallets,
        selected.at(-1)!.at,
        selected.reduce((sum, row) => sum + row.usd, 0),
        selected.map((row) => row.id),
        "trades",
        "Carteiras distintas com volume relevante cada uma, no mesmo lado e resultado em até 60 segundos. Proximidade não comprova coordenação ou identidade comum.",
      );
    }

  const contexts = new Map<string, Context>();
  const rejectedContexts = new Set<string>();
  for (const row of context) {
    const market = condition(row.conditionId),
      epoch = Date.parse(row.at),
      known = Date.parse(row.knownAt);
    if (
      !market ||
      !outcomeIndex(row.outcomeIndex) ||
      typeof row.source !== "string" ||
      !row.source.trim() ||
      row.source.length > 200 ||
      !Number.isFinite(epoch) ||
      !Number.isFinite(known) ||
      epoch > known ||
      known > asOf
    )
      continue;
    if (
      row.kind === "price"
        ? !validPrice(row.midpoint)
        : !["trailing", "leading", "tied"].includes(row.state) || typeof row.changed !== "boolean"
    )
      continue;
    const key = JSON.stringify([market, row.outcomeIndex, row.kind, epoch, row.source.trim()]);
    if (rejectedContexts.has(key)) continue;
    const normalized = {
      ...row,
      conditionId: market,
      source: row.source.trim(),
      epoch,
      known,
      key,
    };
    const previous = contexts.get(key);
    const payload = (item: Context) =>
      item.kind === "price" ? item.midpoint : JSON.stringify([item.state, item.changed]);
    if (previous && payload(previous) !== payload(normalized)) {
      contexts.delete(key);
      rejectedContexts.add(key);
    } else if (!previous || known < previous.known) contexts.set(key, normalized);
  }
  const contextsByMarket = new Map<string, Context[]>();
  for (const row of contexts.values()) {
    const key = JSON.stringify([row.conditionId, row.outcomeIndex]);
    pushTo(contextsByMarket, key, row);
  }
  for (const rows of contextsByMarket.values())
    rows.sort((a, b) => a.epoch - b.epoch || a.known - b.known || textOrder(a.key, b.key));
  let comparisons = 0;
  for (const episode of allEpisodes) {
    const rows = episode.rows.filter((row) => row.knownAt != null);
    if (!rows.length) continue;
    const first = rows[0]!,
      last = rows.at(-1)!;
    const candidates = contextsByMarket.get(JSON.stringify([first.condition, first.outcome])) ?? [];
    const nearby: Context[] = [];
    for (
      let i = bound(candidates, first.at - WINDOW_MS, (row) => row.epoch);
      i < candidates.length;
      i++
    ) {
      const row = candidates[i]!;
      if (row.epoch > last.at + WINDOW_MS) break;
      if (++comparisons > 1_000_000)
        throw new RangeError("Contexto excede o orçamento da análise. Reduza o recorte.");
      nearby.push(row);
    }
    const prefix = [0];
    for (const row of rows) prefix.push(prefix.at(-1)! + row.usd);
    let sport: { context: Context; start: number; end: number; usd: number } | null = null;
    for (const row of nearby)
      if (row.kind === "sports") {
        if (first.side === "BUY" ? row.state !== "trailing" : !row.changed) continue;
        const start = bound(rows, row.known, (trade) => trade.at, true);
        const end = bound(rows, row.epoch + WINDOW_MS, (trade) => trade.at, true);
        const usd = end > start ? prefix[end]! - prefix[start]! : 0;
        if (meets(usd) && (!sport || row.known > sport.context.known))
          sport = { context: row, start, end, usd };
      }
    if (sport) {
      const row = sport.context,
        after = rows.slice(sport.start, sport.end);
      if (first.side === "BUY")
        emit(
          "trailing-buy",
          first.condition,
          [first.wallet],
          after.at(-1)!.at,
          sport.usd,
          after.map((trade) => trade.id),
          "sport",
          `Compras observadas após estado trailing da fonte ${row.source}, observado em ${iso(row.epoch)} e conhecido em ${iso(row.known)}. Sem placar inferido nem causalidade comprovada.`,
          row.key,
        );
      else
        emit(
          "context-sell",
          first.condition,
          [first.wallet],
          after.at(-1)!.at,
          sport.usd,
          after.map((trade) => trade.id),
          "sport",
          `Vendas observadas após mudança de estado esportivo informada por ${row.source}, observada em ${iso(row.epoch)} e conhecida em ${iso(row.known)}. Não comprova reação à partida.`,
          row.key,
        );
    }
    if (first.side !== "BUY" || !meets(prefix.at(-1)!)) continue;
    const before = new Map<string, Context>();
    for (const row of nearby)
      if (row.kind === "price" && row.known < first.at) {
        const previous = before.get(row.source);
        if (!previous || row.known > previous.known) before.set(row.source, row);
      }
    let priced: { start: Context & { kind: "price" }; end: Context & { kind: "price" } } | null =
      null;
    for (const end of nearby)
      if (end.kind === "price" && end.epoch > last.at && end.known - last.at <= WINDOW_MS) {
        const start = before.get(end.source);
        if (
          !start ||
          start.kind !== "price" ||
          Math.abs(end.midpoint - start.midpoint) + EPS < PRICE_MOVE
        )
          continue;
        if (!priced || end.known < priced.end.known) priced = { start, end };
      }
    if (priced) {
      const { start, end } = priced;
      emit(
        "price-move",
        first.condition,
        [first.wallet],
        end.known,
        prefix.at(-1)!,
        rows.map((row) => row.id),
        "price",
        `Preço observado passou de ${(start.midpoint * 100).toFixed(2)}% em ${iso(start.epoch)} para ${(end.midpoint * 100).toFixed(2)}% em ${iso(end.epoch)}, conhecido em ${iso(end.known)}, após as compras. Fonte ${end.source}. Não atribui impacto às operações.`,
        `${start.key}:${end.key}`,
      );
    }
  }
  const wallets: LargeMovementAnalysis["wallets"] = new Map();
  const relevantAt = new Map<string, number>();
  for (const movement of movements.values())
    for (const wallet of movement.value.walletIds)
      relevantAt.set(wallet, Math.max(relevantAt.get(wallet) ?? -Infinity, movement.epoch));
  for (const [key, pair] of pairs) {
    const profile = profiles.get(pair.wallet);
    if (profile) profile.peakEntryUsd = Math.max(profile.peakEntryUsd, pair.peak);
    if (qualifyingPairs.has(key) && profile) {
      profile.lastAt = iso(relevantAt.get(pair.wallet) ?? pair.rows.at(-1)!.at);
      wallets.set(pair.wallet, profile);
    }
  }
  const ordered = [...movements.values()]
    .sort((a, b) => b.epoch - a.epoch || textOrder(a.value.id, b.value.id))
    .map((row) => row.value);
  const fills = ordered.filter((row) => row.kind === "large-buy" || row.kind === "large-sell");
  if (fills.length) {
    const targetIds = new Set(fills.map((row) => row.tradeIds[0]!));
    const intensities = observedFillIntensities(byId.values(), targetIds);
    const walletIntensities = observedFillIntensities(byId.values(), targetIds, "wallet");
    const peerIntensities = context.length
      ? observedFillIntensities(byId.values(), targetIds, "peers")
      : null;
    const contextByTrade = new Map<string, LargeMovement>();
    for (const event of ordered) {
      if (event.coverage === "trades") continue;
      for (const id of event.tradeIds) {
        if (!targetIds.has(id)) continue;
        // Ordered newest first so a later pass retains the earliest admissible evidence.
        contextByTrade.set(id, event);
      }
    }
    for (const fill of fills) {
      const tradeId = fill.tradeIds[0]!;
      const intensity = intensities.get(tradeId);
      const walletIntensity = walletIntensities.get(tradeId);
      const peers = peerIntensities?.get(tradeId);
      if (intensity) fill.intensity = intensity;
      if (walletIntensity) fill.walletIntensity = walletIntensity;
      const contextEvent = contextByTrade.get(tradeId);
      const fillKnownAt = byId.get(tradeId)?.knownAt;
      if (
        peers &&
        peers.percentile >= 95 &&
        walletIntensity &&
        walletIntensity.percentile >= 95 &&
        contextEvent &&
        contextEvent.coverage !== "trades" &&
        fillKnownAt != null
      ) {
        fill.historicalDeviation = {
          version: "contextual-fill-v1",
          context: contextEvent.coverage,
          contextMovementId: contextEvent.id,
          availableAt: iso(Math.max(fillKnownAt, Date.parse(contextEvent.at))),
          peers,
        };
      }
    }
  }
  return {
    wallets: new Map([...wallets].sort(([a], [b]) => textOrder(a, b))),
    qualifyingPairs: new Set([...qualifyingPairs].sort(textOrder)),
    movements: ordered,
  };
}
