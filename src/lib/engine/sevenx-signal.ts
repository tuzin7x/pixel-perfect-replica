import { BET_MAX_SPREAD, MIN_EDGE, netAsk } from "./value-ledger.ts";

export type SevenXMode = "pre_match" | "live" | "fix";
export type SevenXEvidence = {
  source: "cito" | "polymarket" | "model" | "fix";
  pillar?: string;
  observedAt: number;
  description: string;
};

type Quote = {
  source: "polymarket";
  observedAt: number;
  conditionId: string;
  teamId: string;
  ask: number;
  bid: number;
  askSize: number;
};

type Forecast = {
  version: string;
  probability: number;
  teamId: string;
  observedAt: number;
  pregameMaxAgeMs?: number;
};

type SignalInput = {
  mode: SevenXMode;
  matchStatus: "upcoming" | "live" | "finished";
  kickoff: number;
  now: number;
  quote: Quote | null;
  forecast: Forecast | null;
  fix: { level: string; observedAt: number; teamId: string } | null;
  evidence: readonly SevenXEvidence[];
  strictConfluence?: boolean;
  minIndependentEvidence?: number;
  opposingFlags?: readonly string[];
};

const MAX_QUOTE_AGE = 20_000;
const MAX_LIVE_STATE_AGE = 30_000;
const MAX_FIX_AGE = 6 * 60_000;
const MIN_ORDER_USD = 20;

const recent = (observed: number, now: number, maxAge: number) =>
  Number.isFinite(observed) && observed <= now && now - observed <= maxAge;

/** Exploratory decisions for the prospective simulation ledger. */
export function assessSevenXSignal(input: SignalInput) {
  const { mode, now, kickoff, matchStatus, quote, forecast, fix } = input;
  if (!Number.isFinite(now) || !Number.isFinite(kickoff) || matchStatus === "finished" ||
      (matchStatus === "upcoming" && now >= kickoff) ||
      (mode === "pre_match" && matchStatus !== "upcoming") ||
      (mode === "live" && matchStatus !== "live")) {
    return { status: "fora_da_fase" } as const;
  }

  const evidence = input.evidence.filter(row => row.description.trim() && recent(row.observedAt, now, Infinity));
  if (matchStatus === "live" && !evidence.some(row => row.source === "cito" &&
      recent(row.observedAt, now, MAX_LIVE_STATE_AGE))) {
    return { status: "telemetria_indisponivel" } as const;
  }
  if (mode === "fix" && (!fix || fix.level !== "alta" || !recent(fix.observedAt, now, MAX_FIX_AGE))) {
    return { status: "fix_sem_gatilho" } as const;
  }
  if (!evidence.some(row => row.source === (mode === "fix" ? "fix" : "cito"))) {
    return { status: "evidencia_indisponivel" } as const;
  }
  if (input.strictConfluence) {
    const flags = (input.opposingFlags ?? []).filter(Boolean);
    if (flags.length > 0) {
      return { status: "sinais_divergentes", opposingFlags: flags } as const;
    }
    const required = Math.max(1, input.minIndependentEvidence ?? 3);
    const pillars = new Set(evidence.map(row => row.pillar ?? row.source));
    if (pillars.size < required) {
      return { status: "evidencia_insuficiente", count: pillars.size, required } as const;
    }
  }
  const maxForecastAge = matchStatus === "live" ? MAX_LIVE_STATE_AGE :
    Math.min(12 * 3600_000, forecast?.pregameMaxAgeMs ?? 3 * 3600_000);
  if (!forecast || !forecast.version || !forecast.teamId || !recent(forecast.observedAt, now, maxForecastAge) ||
      !(forecast.probability > 0.5 && forecast.probability < 1)) {
    return { status: "modelo_indisponivel" } as const;
  }
  if (mode === "fix" && fix?.teamId !== forecast.teamId) {
    return { status: "sinais_divergentes" } as const;
  }
  if (!quote || quote.source !== "polymarket" || !/^0x[0-9a-f]{64}$/i.test(quote.conditionId) ||
      quote.teamId !== forecast.teamId || !recent(quote.observedAt, now, MAX_QUOTE_AGE) ||
      !(quote.ask > 0 && quote.ask < 1) || !(quote.bid > 0 && quote.bid <= quote.ask) ||
      Math.round((quote.ask - quote.bid) * 1e6) > BET_MAX_SPREAD * 1e6 || !Number.isFinite(quote.askSize) ||
      quote.ask * quote.askSize < MIN_ORDER_USD) {
    return { status: "cotacao_indisponivel" } as const;
  }

  const cost = netAsk(quote.ask);
  const edge = forecast.probability / cost - 1;
  const pricing = {
    probability: forecast.probability,
    ask: quote.ask,
    decimalOdds: 1 / quote.ask,
    cost,
    edge,
    liquidityUsd: quote.ask * quote.askSize,
    quoteAt: quote.observedAt,
  };
  if (edge < MIN_EDGE) return { status: "sem_valor", ...pricing } as const;

  return {
    status: "sinal_simulado", mode, teamId: quote.teamId, conditionId: quote.conditionId,
    ...pricing, modelVersion: forecast.version, observedAt: now, evidence,
  } as const;
}
