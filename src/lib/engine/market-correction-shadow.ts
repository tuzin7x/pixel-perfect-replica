/**
 * Shadow `market-correction-v1/beta0` (pure; quant review round 2, 2026-11-09).
 *
 * The value track's prospective reference: market prior + frozen correction,
 *
 *   p1 = sigmoid(logit(m) + α + β·(logit(elo) − logit(m))),  β = 0, α = 0 (frozen)
 *
 * where m is the no-margin fair P(team1) of the latest tradeable Polymarket
 * tick observed before the recording time (<= 30 min old, both books real,
 * spread <= 0,10) and before kickoff, and `elo` the champion
 * `elo-series-v1/k24` row recorded before it (only an input of the β term,
 * which is 0 today). With β = 0 the row IS the market at recording time
 * (EV 0): it measures, on the same paired boards as every model, how far the
 * price at first sight (from T-24h) is from the close and from the Elo.
 *
 * Recorded once per fixture in shadow_forecasts (append-only, pre-kickoff
 * trigger), never a pick, gate, stake or model vote. β changes only by a new
 * version string after a pre-registered test (`gateBeta`, market-correction.ts).
 */
import { correctionMovement, logit, type Correction } from "./market-correction";
import { quoteFair1, CLOSE_MAX_SPREAD, type CloseQuote } from "./market-close";
import { shadowEligible, SHADOW_CHAMPION, SHADOW_MARKET_CORRECTION_VERSION, SHADOW_RECORD_WINDOW_MS, type ShadowForecastDraft, type ShadowTarget } from "./shadow-forecast";

export { SHADOW_MARKET_CORRECTION_VERSION };

/** Pre-registered 2026-11-09 (docs/agents/diario-decisoes.md, "Quant rodada 2"). Changing any value = new version. */
export const MARKET_SHADOW_PARAMS = {
  correction: { beta: 0, intercept: 0 } as Correction,
  maxQuoteAgeMs: 30 * 60_000,
  maxSpread: CLOSE_MAX_SPREAD,
  windowMs: SHADOW_RECORD_WINDOW_MS,
  modelVersion: SHADOW_CHAMPION,
} as const;

/** Market-derived shadow rows: scored, never promoted, never a vote or a pick. */
export const isMarketReference = (version: string): boolean => /^market-correction/.test(version);

export type MarketShadowModel = { team1_id: string; team2_id: string; team1_prob: unknown; created_at: string };
export type TopFactor = { name: string; value: number | null; logitContribution: number };

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Latest usable quote for the fixture as of `now`, oriented to the fixture's team1. */
export function latestMarketQuote(fixture: Pick<ShadowTarget, "team1_id" | "team2_id" | "scheduled_at">, ticks: readonly CloseQuote[], now: number,
  maxAgeMs: number = MARKET_SHADOW_PARAMS.maxQuoteAgeMs): { quote: CloseQuote; market1: number } | null {
  const start = fixture.scheduled_at ? Date.parse(fixture.scheduled_at) : NaN;
  if (!Number.isFinite(start)) return null;
  let best: { quote: CloseQuote; market1: number; at: number } | null = null;
  for (const t of ticks) {
    if (t.tradeable !== true) continue;
    const at = Date.parse(t.observed_at);
    if (!Number.isFinite(at) || at > now || !(at < start) || now - at > maxAgeMs) continue;
    const f = quoteFair1(t);
    if (f === null) continue;
    const m1 = t.team1_id === fixture.team1_id && t.team2_id === fixture.team2_id ? f
      : t.team1_id === fixture.team2_id && t.team2_id === fixture.team1_id ? 1 - f : null;
    if (m1 === null) continue;
    if (!best || at > best.at || (at === best.at && String(t.id ?? "").localeCompare(String(best.quote.id ?? ""), "en", { numeric: true }) > 0))
      best = { quote: t, market1: m1, at };
  }
  return best ? { quote: best.quote, market1: best.market1 } : null;
}

/** Champion Elo P(team1) recorded before `now`, oriented to the fixture; null when absent. */
function modelP1(fixture: Pick<ShadowTarget, "team1_id" | "team2_id">, model: MarketShadowModel | null | undefined, now: number): number | null {
  if (!model || !(Date.parse(model.created_at) <= now)) return null;
  const p = Number(model.team1_prob);
  if (!(p > 0 && p < 1)) return null;
  if (model.team1_id === fixture.team1_id && model.team2_id === fixture.team2_id) return p;
  if (model.team1_id === fixture.team2_id && model.team2_id === fixture.team1_id) return 1 - p;
  return null;
}

/** The three terms of the corrected logit, by absolute weight (the per-fixture "what moved it"). */
export function topFactors(market1: number, model1: number | null, c: Correction): TopFactor[] {
  const lm = logit(market1);
  const gap = model1 === null ? 0 : logit(model1) - lm;
  return [
    { name: "preço sem margem do mercado (Polymarket)", value: r6(market1), logitContribution: r6(lm) },
    { name: `β × (logit ${MARKET_SHADOW_PARAMS.modelVersion} − logit mercado)`, value: c.beta, logitContribution: r6(c.beta * gap) },
    { name: "α (intercepto)", value: c.intercept, logitContribution: r6(c.intercept) },
  ].sort((a, b) => Math.abs(b.logitContribution) - Math.abs(a.logitContribution)).slice(0, 3);
}

/** One draft per eligible fixture with a fresh pre-kickoff book; null otherwise. */
export function marketCorrectionDraft(fixture: ShadowTarget, ticks: readonly CloseQuote[], model: MarketShadowModel | null | undefined,
  now: number): ShadowForecastDraft | null {
  // Also a `postponed` fixture with a known time (allowPostponed): the fresh pre-kickoff book
  // below is the proof that the game is about to start.
  if (!shadowEligible(fixture, now, MARKET_SHADOW_PARAMS.windowMs, true)) return null;
  const q = latestMarketQuote(fixture, ticks, now);
  if (!q) return null;
  const c = MARKET_SHADOW_PARAMS.correction;
  const m1 = modelP1(fixture, model, now);
  const mv = correctionMovement(q.market1, m1 ?? q.market1, c);
  const p = r6(mv.probability1);
  const format = String(fixture.format).toUpperCase() as ShadowForecastDraft["format"];
  const t = q.quote;
  return {
    match_id: fixture.id, model_version: SHADOW_MARKET_CORRECTION_VERSION, model_role: "challenger",
    team1_id: fixture.team1_id!, team2_id: fixture.team2_id!, format, scheduled_at: fixture.scheduled_at!,
    // Latest information used: the quote itself (no results enter).
    data_cutoff_at: t.observed_at,
    team1_prob: p, chosen_team_id: p > 0.5 ? fixture.team1_id : p < 0.5 ? fixture.team2_id : null,
    hashInput: `${SHADOW_MARKET_CORRECTION_VERSION}|${fixture.id}|${fixture.team1_id}|${fixture.team2_id}|${format}|${fixture.scheduled_at}|${t.id ?? ""}|${t.observed_at}|${r6(q.market1)}|${m1 === null ? "" : r6(m1)}|${c.beta}|${c.intercept}|${p}`,
    coverage: { quoteAgeSeconds: Math.round((now - Date.parse(t.observed_at)) / 1000), quoteSource: "polymarket_odds_ticks", modelAvailable: m1 !== null,
      // Marks the rows of delayed fixtures so any analysis can separate the two populations.
      ...(fixture.status === "postponed" ? { fixtureStatus: "postponed" } : {}) },
    inputs: {
      oddsUsed: true, track: "apostas de valor (avaliação)", neverPick: true,
      market1: r6(q.market1), correction: { beta: c.beta, intercept: c.intercept },
      model: { version: MARKET_SHADOW_PARAMS.modelVersion, p1: m1 === null ? null : r6(m1) },
      deltaVsMarketPp: r6(mv.deltaPp), modelGapPp: m1 === null ? null : r6(mv.modelGapPp),
      topFactors: topFactors(q.market1, m1, c),
      quote: { id: t.id ?? null, observedAt: t.observed_at, team1_id: t.team1_id, team2_id: t.team2_id,
        team1_ask: Number(t.team1_ask), team1_bid: Number(t.team1_bid), team2_ask: Number(t.team2_ask), team2_bid: Number(t.team2_bid) },
    },
  };
}
