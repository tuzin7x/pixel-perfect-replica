import { conditionKey } from "@/lib/terminal-market-links";
import { terminalTradeValue } from "@/lib/pro-terminal-view";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";
import type { ObservedMarketTrade } from "./live-market-board";

/** Evidence-only timeline, never a fixture prediction, manipulation verdict or complete ledger. */
export type FixersPhase = "hours" | "minutes" | "live";
export type FixersStatus = "upcoming" | "live" | "finished" | string;
export type FixersEvidenceEvent = {
  id: string;
  at: string;
  title: string;
  fact: string;
  meaning: string;
  walletId: string | null;
  walletAddress: string | null;
  outcome: string | null;
  usd: number | null;
  source: "fill" | "movement";
};
export type FixersVerifiedPricePoint = {
  at: string;
  knownAt?: string;
  midpoint1: number | null;
  midpoint2: number | null;
  tradeable: boolean;
};
export type FixersPhaseReport = {
  phase: FixersPhase;
  title: string;
  from: string;
  until: string;
  trades: number;
  buysUsd: number | null;
  sellsUsd: number | null;
  grossUsd: number | null;
  lead: { outcome: string; amount: number; percentage: number } | null;
  walletFlow: { direction: "alinhado" | "divergente"; outcome: string; usd: number } | null;
  price: { outcome: string; fromCents: number; toCents: number; changePp: number } | null;
  wallets: number;
  events: FixersEvidenceEvent[];
  score: number | null;
  verdict: "baixa" | "moderada" | "alta" | "extremamente alta" | "insuficiente";
  scoreChange: number | null;
  explanation: string[];
  coverage: string[];
};
export type FixersReport = {
  conditionId: string;
  phases: FixersPhaseReport[];
  current: FixersPhaseReport | null;
  sampleLimited: boolean;
  scoredAs: "observed-signals-v1";
};

const CONDITION = /^0x[0-9a-f]{64}$/;
const DAY = 86_400_000;
const THIRTY_MIN = 30 * 60_000;
const FIFTEEN_MIN = 15 * 60_000;
const LABELS: Record<FixersPhase, string> = {
  hours: "Horas antes · T−24h até T−30min",
  minutes: "Minutos antes · T−30min até o horário previsto",
  live: "Após o horário previsto · jogo ao vivo ou encerrado",
};
const MOVEMENT_LABELS: Record<LargeMovement["kind"], string> = {
  "large-buy": "Compra relevante",
  "large-sell": "Venda relevante",
  "accumulated-entry": "Entrada acumulada",
  "side-switch": "Troca de lado registrada",
  burst: "Rajada de operações",
  correlated: "Movimentos correlacionados",
  "price-move": "Variação de preço associada ao recorte",
  "context-sell": "Venda em contexto de mercado",
  "trailing-buy": "Compra em momento de desvantagem",
  "exposure-change": "Mudança de exposição observada",
};
const MOVEMENT_WEIGHTS: Partial<Record<LargeMovement["kind"], number>> = {
  "large-buy": 6, "large-sell": 6, "accumulated-entry": 12,
  "side-switch": 23, burst: 13, correlated: 12, "price-move": 14,
  "context-sell": 8, "trailing-buy": 8, "exposure-change": 12,
};

type Fill = ObservedMarketTrade & {
  at: number;
  amount: number | null;
  walletId: string | null;
  outcomeName: string | null;
};
const timestamp = (raw: string) => {
  const n = Date.parse(raw);
  return Number.isFinite(n) ? n : null;
};
const validWalletAddress = (raw: unknown): raw is string =>
  typeof raw === "string" && /^0x[0-9a-f]{40}$/i.test(raw);

function usd(rows: readonly Fill[], direction?: "BUY" | "SELL"): number | null {
  let amount = 0;
  for (const row of rows) {
    if (direction && row.side !== direction) continue;
    if ((row.side !== "BUY" && row.side !== "SELL") || row.amount === null) return null;
    amount += row.amount;
  }
  return Number.isFinite(amount) ? amount : null;
}
function verdict(score: number | null): FixersPhaseReport["verdict"] {
  if (score === null) return "insuficiente";
  return score >= 70 ? "extremamente alta" : score >= 45 ? "alta" : score >= 20 ? "moderada" : "baixa";
}

/**
 * Pure, cumulative snapshot built from fetched operations and independently
 * qualified movements. It never manufactures quotes, inventories or payouts.
 * The index is NOT a calibrated probability of match-fixing.
 */
export function buildFixersPhaseReport(input: {
  conditionId: string;
  scheduledAt: string;
  matchStatus: FixersStatus;
  asOf: number;
  trades: readonly ObservedMarketTrade[];
  movements: readonly LargeMovement[];
  minUsd: number;
  priceHistory?: readonly FixersVerifiedPricePoint[];
  priceOutcomes?: readonly [string, string] | undefined;
}): FixersReport {
  const conditionId = conditionKey(input.conditionId);
  const base: FixersReport = {
    conditionId, phases: [], current: null, sampleLimited: false, scoredAs: "observed-signals-v1",
  };
  const kickoff = timestamp(input.scheduledAt);
  if (!CONDITION.test(conditionId) || kickoff === null ||
    !Number.isFinite(input.asOf) || input.asOf <= 0) return base;

  const seen = new Set<string>();
  const all = input.trades.flatMap((row): Fill[] => {
    const at = timestamp(row.timestamp);
    if (!row.id || seen.has(row.id) || conditionKey(row.condition_id) !== conditionId ||
      at === null || at > input.asOf || at < kickoff - DAY ||
      (row.side !== "BUY" && row.side !== "SELL")) return [];
    seen.add(row.id);
    const amount = terminalTradeValue(row);
    return [{
      ...row, at, amount: amount !== null && amount >= 0 ? amount : null,
      walletId: row.wallet_id || null,
      outcomeName: typeof row.outcome === "string" && row.outcome.trim() ? row.outcome.trim() : null,
    }];
  }).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  // The page fetches at most 200 fills per condition. A full unseen market is never implied.
  const sampleLimited = input.trades.filter(row => conditionKey(row.condition_id) === conditionId).length >= 200;
  const movements = input.movements.filter(move =>
    conditionKey(move.conditionId) === conditionId &&
    timestamp(move.at) !== null && timestamp(move.at)! <= input.asOf &&
    timestamp(move.at)! >= kickoff - DAY,
  ).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));

  const windows: { phase: FixersPhase; from: number; until: number }[] = [
    { phase: "hours", from: kickoff - DAY, until: Math.min(kickoff - THIRTY_MIN, input.asOf) },
    { phase: "minutes", from: kickoff - THIRTY_MIN, until: Math.min(kickoff, input.asOf) },
  ];
  if ((input.matchStatus === "live" || input.matchStatus === "finished") && input.asOf >= kickoff) {
    windows.push({ phase: "live", from: kickoff, until: input.asOf });
  }
  let previousScore: number | null = null;
  const phases: FixersPhaseReport[] = [];

  for (const window of windows) {
    if (window.until <= window.from) continue;
    const part = all.filter(row =>
      row.at >= window.from && (window.phase === "live" ? row.at <= window.until : row.at < window.until));
    const cumulative = all.filter(row => row.at <= window.until);
    const partMovements = movements.filter(move => {
      const at = Date.parse(move.at);
      return at >= window.from && (window.phase === "live" ? at <= window.until : at < window.until);
    });
    const pastMovements = movements.filter(move => Date.parse(move.at) <= window.until);
    const buyers = part.filter(row => row.side === "BUY");
    const buyTotal = usd(part, "BUY");
    const sellTotal = usd(part, "SELL");
    const gross = usd(part);
    const wallets = new Set(part.flatMap(row => row.walletId ? [row.walletId] : []));
    // Historical prices are used only when the server recorded when each
    // verified observation was available. No retrospective future leakage.
    const priceRows = (input.priceHistory ?? []).flatMap(point => {
      const at = timestamp(point.at), known = timestamp(point.knownAt ?? "");
      if (at === null || known === null ||
        at < window.from || at > window.until || known > window.until ||
        !point.tradeable || point.midpoint1 === null || point.midpoint2 === null ||
        !(point.midpoint1 > 0 && point.midpoint1 < 1 &&
          point.midpoint2 > 0 && point.midpoint2 < 1)) return [];
      return [{ at, p: point.midpoint1 }];
    }).sort((a, b) => a.at - b.at);
    const firstQuote = priceRows[0], lastQuote = priceRows.at(-1);
    const price = firstQuote && lastQuote && lastQuote.at > firstQuote.at
      ? {
          outcome: input.priceOutcomes?.[0] || "Resultado 1",
          fromCents: firstQuote.p * 100, toCents: lastQuote.p * 100,
          changePp: (lastQuote.p - firstQuote.p) * 100,
        }
      : null;

    const byOutcome = new Map<string, number>();
    let lead: FixersPhaseReport["lead"] = null;
    if (buyTotal !== null && buyTotal > 0 && buyers.every(row => row.outcomeName !== null)) {
      for (const row of buyers) {
        const outcome = row.outcomeName!;
        byOutcome.set(outcome, (byOutcome.get(outcome) ?? 0) + row.amount!);
      }
      const top = [...byOutcome].sort((a, b) => b[1] - a[1])[0];
      if (top) lead = { outcome: top[0], amount: top[1], percentage: 100 * top[1] / buyTotal };
    }

    // Descriptive comparison only: buys by qualified wallets vs buys in the
    // observed market. It does not reconstruct net exposure or prove collusion.
    const qualifiedWallets = new Set(
      partMovements.flatMap(move => move.walletIds).concat(
        part.filter(row => row.amount !== null && row.amount >= input.minUsd && row.walletId)
          .map(row => row.walletId!),
      ),
    );
    let walletFlow: FixersPhaseReport["walletFlow"] = null;
    const selectedBuys = buyers.filter(row => row.walletId && qualifiedWallets.has(row.walletId));
    if (lead && selectedBuys.length &&
      selectedBuys.every(row => row.amount !== null && row.outcomeName !== null)) {
      const byQualifiedSide = new Map<string, number>();
      for (const row of selectedBuys)
        byQualifiedSide.set(row.outcomeName!, (byQualifiedSide.get(row.outcomeName!) ?? 0) + row.amount!);
      const first = [...byQualifiedSide].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
      if (first && first[1] > 0) walletFlow = {
        outcome: first[0], usd: first[1],
        direction: first[0] === lead.outcome ? "alinhado" : "divergente",
      };
    }
    const events: FixersEvidenceEvent[] = partMovements.map(move => {
      const wallet = all.find(row => move.walletIds.includes(row.walletId ?? "") && row.at <= Date.parse(move.at));
      const value = Number.isFinite(move.valueUsd) && move.valueUsd >= 0 ? move.valueUsd : null;
      return {
        id: "move:" + move.id, at: move.at, source: "movement" as const,
        title: MOVEMENT_LABELS[move.kind],
        fact: `${MOVEMENT_LABELS[move.kind]} no mercado verificado · ${value === null ? "valor incompleto" : value.toFixed(2) + " USD"} · ${move.walletIds.length} carteira(s)`,
        meaning: move.kind === "side-switch"
          ? "Venda e compra de lados diferentes observadas; o inventário total e a motivação não foram comprovados."
          : "Evento qualificado pelo detector existente; sozinho não demonstra irregularidade.",
        walletId: wallet?.walletId ?? move.walletIds[0] ?? null,
        walletAddress: validWalletAddress(wallet?.wallet?.address) ? wallet!.wallet!.address : null,
        outcome: wallet?.outcomeName ?? null, usd: value,
      };
    });
    // Single-operation highlight only when the same market has a verified notional above the threshold.
    for (const fill of part) {
      if (fill.amount === null || fill.amount < input.minUsd) continue;
      events.push({
        id: "fill:" + fill.id, at: fill.timestamp, source: "fill",
        title: fill.side === "BUY" ? "Compra relevante" : "Venda relevante",
        fact: `${fill.side === "BUY" ? "Compra" : "Venda"} de ${fill.amount.toFixed(2)} USD · ${fill.outcomeName ?? "resultado não identificado"}`,
        meaning: fill.side === "SELL"
          ? "Venda observada; não é possível confirmar cashout ou encerramento da posição por esta operação."
          : "Entrada registrada; valor elevado isolado não indica manipulação.",
        walletId: fill.walletId,
        walletAddress: validWalletAddress(fill.wallet?.address) ? fill.wallet!.address : null,
        outcome: fill.outcomeName, usd: fill.amount,
      });
    }
    // Report changes in observed flow without asserting inventory state.
    const byWallet = new Map<string, Fill[]>();
    for (const row of cumulative) {
      if (!row.walletId || !row.outcomeName) continue;
      const old = byWallet.get(row.walletId) ?? [];
      old.push(row);
      byWallet.set(row.walletId, old);
    }
    let switches = 0;
    for (const [id, sequence] of byWallet) {
      for (let i = 1; i < sequence.length; i++) {
        const first = sequence[i - 1]!, next = sequence[i]!;
        if (next.at <= first.at || next.at - first.at > FIFTEEN_MIN ||
          first.side !== "SELL" || next.side !== "BUY" ||
          first.outcomeName === next.outcomeName) continue;
        switches++;
        if (next.at >= window.from && next.at <= window.until) {
          events.push({
            id: "switch:" + first.id + ":" + next.id, at: next.timestamp,
            source: "fill", title: "Mudança de lado observada",
            fact: `${first.outcomeName} (venda) → ${next.outcomeName} (compra), mesma carteira e mercado`,
            meaning: "Sequência de duas execuções; não comprova fechamento completo ou intenção da carteira.",
            walletId: id,
            walletAddress: validWalletAddress(next.wallet?.address) ? next.wallet!.address : null,
            outcome: next.outcomeName, usd: next.amount,
          });
        }
      }
    }
    events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));

    const known = cumulative.length > 0 && !sampleLimited &&
      cumulative.every(row => row.amount !== null && row.walletId !== null);
    let score: number | null = null;
    const explanations: string[] = [];
    if (known) {
      // Different events derived from the SAME trading-volume stream contribute
      // at most one volume family. Otherwise a busy wallet would be counted as
      // multiple independent proof sources.
      const groups = new Map<string, number>();
      const addGroup = (group: string, weight: number) =>
        groups.set(group, Math.max(groups.get(group) ?? 0, weight));
      for (const type of new Set(pastMovements.map(row => row.kind))) {
        const weight = MOVEMENT_WEIGHTS[type] ?? 0;
        if (!weight) continue;
        const group =
          type === "large-buy" || type === "large-sell" ||
          type === "accumulated-entry" || type === "burst" ? "volume" :
          type === "side-switch" || type === "exposure-change" ||
          type === "correlated" ? "wallet" : "context";
        addGroup(group, weight);
        explanations.push(`${MOVEMENT_LABELS[type]}: evento qualificado, sem inferência de causalidade.`);
      }
      if (switches > 0) {
        addGroup("wallet", 20);
        explanations.push("Venda seguida de compra oposta observada pela mesma carteira, sem prova de liquidação integral.");
      }
      if (price && Math.abs(price.changePp) >= 5) {
        addGroup("context", 14);
        explanations.push(`Preço histórico verificado de ${price.outcome} variou ${price.changePp.toFixed(1)} ponto(s) percentual(is) nesta fase; a causa não é conhecida.`);
      }
      const totalBuys = cumulative.filter(row => row.side === "BUY");
      const allBuyUsd = usd(totalBuys);
      if (totalBuys.length >= 3 && allBuyUsd !== null && allBuyUsd >= input.minUsd) {
        const totals = new Map<string, number>();
        for (const row of totalBuys)
          totals.set(row.walletId!, (totals.get(row.walletId!) ?? 0) + row.amount!);
        if (totals.size >= 2) {
          const largest = Math.max(...totals.values()) / allBuyUsd;
          if (largest >= 0.7) {
            addGroup("concentration", largest >= 0.9 ? 18 : 12);
            explanations.push(`Uma carteira concentra ${(largest * 100).toFixed(0)}% das compras verificáveis nesta amostra.`);
          }
        }
      }
      const familyCount = groups.size;
      const raw = [...groups.values()].reduce((sum, value) => sum + value, 0) +
        (familyCount >= 3 ? 10 : 0);
      score = Math.max(0, Math.min(100, Math.round(
        familyCount < 2 ? Math.min(raw, 19) : familyCount < 3 ? Math.min(raw, 44) : raw,
      )));
    }
    const coverage = [
      "Amostra retrospectiva de operações registradas; não é o volume total do mercado nem histórico integral de posições.",
      "Operações podem ter sido recebidas após a fase indicada; a reconstrução não representa um alerta histórico emitido naquele momento.",
      "Etapas definidas pelo horário agendado, que pode diferir do início real.",
      "Preços executados não substituem cotações históricas verificadas.",
      "Venda isolada não prova cashout, resgate, redução líquida ou posição encerrada.",
    ];
    if (sampleLimited) coverage.unshift("Limite de 200 operações atingido; índice e comparação incompletos.");
    if (part.some(row => row.amount === null)) coverage.unshift("Algumas operações não têm valor confiável em USD.");
    const explanation = [
      part.length
        ? `${part.length} operação(ões) observada(s), de ${wallets.size} carteira(s) identificada(s).`
        : "Nenhuma operação desta fase aparece na amostra recuperada.",
      lead ? `${lead.outcome} recebeu ${lead.percentage.toFixed(0)}% das compras com resultado verificado nesta fase.`
        : "Não é possível identificar o lado dominante com segurança nesta fase.",
      walletFlow
        ? walletFlow.direction === "alinhado"
          ? `Carteiras relevantes e compras gerais apontam para ${walletFlow.outcome}, sem implicar posição líquida ou causalidade.`
          : `Divergência observada: carteiras relevantes compraram mais ${walletFlow.outcome}, enquanto as compras gerais favoreceram ${lead?.outcome ?? "outro lado"}.`
        : "Alinhamento entre carteiras relevantes e fluxo geral não verificável nesta etapa.",
      ...explanations,
      score === null
        ? "Índice indisponível por cobertura insuficiente; não se infere ausência de irregularidade."
        : "Índice heurístico de sinais, não probabilidade calibrada de match-fixing nem acusação de fraude.",
    ];
    phases.push({
      phase: window.phase, title: LABELS[window.phase],
      from: new Date(window.from).toISOString(), until: new Date(window.until).toISOString(),
      trades: part.length, buysUsd: buyTotal, sellsUsd: sellTotal, grossUsd: gross,
      lead, walletFlow, price, wallets: wallets.size, events: events.slice(0, 12),
      score, verdict: verdict(score),
      scoreChange: score === null || previousScore === null ? null : score - previousScore,
      explanation, coverage,
    });
    previousScore = score;
  }
  return { ...base, phases, current: phases.at(-1) ?? null, sampleLimited };
}
