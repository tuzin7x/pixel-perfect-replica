import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { priceState, showsOdds, type PriceState } from "@/lib/polymarket/odds-board";
import { pickDisplay } from "@/lib/pick-display";
import type { FrozenBotPick } from "@/lib/frozen-bot-pick";
import type { FinVerdict } from "@/lib/engine/financial-eligibility";
import { BET_MAX_SPREAD, edgeNet, executableSide, lineMove, marketFair1, minOddsFor, minOddsNetFor, valueGuard } from "@/lib/engine/value-ledger";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { OrientedLineOpen } from "@/lib/line-open";

/** Short card labels; the Odds CS2 page keeps the long PRICE_LABEL texts. */
export const MARKET_SHORT_LABEL: Record<PriceState, string> = {
  tradeable: "Negociável", stale: "Preço desatualizado", wide_spread: "Spread largo",
  one_sided: "Só um lado", no_book: "Sem livro", read_failed: "Leitura falhou", resolved: "Encerrado",
};

/**
 * Pure display rules for the Painel "Pro Terminal" cards and toolbar.
 * Model probability and market price are separate cells; neither is derived
 * from the other, and nothing here feeds the prediction model.
 */

/** Case/accent-insensitive normalization for the board search box. */
export function normalizeSearch(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
}

/** True when every word of `query` appears in some field (team, tournament, stage). */
export function matchesBoardSearch(fields: ReadonlyArray<string | null | undefined>, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const hay = normalizeSearch(fields.filter(Boolean).join(" "));
  return q.split(" ").every((w) => hay.includes(w));
}

export type BoardStatusFilter = "all" | "soon" | "live" | "verifying" | "upcoming";
export type BoardSectionId = "soon" | "live" | "verifying" | "upcoming" | "favorites";

export const STATUS_FILTER_LABEL: Record<BoardStatusFilter, string> = {
  all: "Todos", soon: "Em breve", live: "Ao vivo", verifying: "Em verificação", upcoming: "Próximas",
};

/** Which dashboard sections a status filter keeps. Favorites only under "Todos". */
export function sectionShown(filter: BoardStatusFilter, section: BoardSectionId): boolean {
  if (filter === "all") return true;
  return filter === section;
}

export type ModelCell =
  | { kind: "percent"; value: number }
  | { kind: "none"; label: string; hint: string };

/**
 * Model probability for the picked side. Only a recorded model probability is
 * ever shown as %; form indexes, preliminary leans and neutral reads are not.
 */
export function modelCell(assessment: TransparentAssessment | null | undefined, side: "team1" | "team2" | null): ModelCell {
  if (!assessment || !side) return { kind: "none", label: "—", hint: "Sem palpite do modelo para este jogo." };
  if (assessment.kind === "recorded_model") {
    const p = side === "team1" ? assessment.probability1 : assessment.probability2;
    if (Number.isFinite(p) && p > 0 && p < 1) return { kind: "percent", value: Math.round(p * 1000) / 10 };
  }
  if (assessment.kind === "preliminary")
    return { kind: "none", label: "Sem %", hint: "Amostra pequena (1–2 séries): só direção, sem percentual." };
  return { kind: "none", label: "Sem %", hint: "Leitura por forma/sinais, sem modelo calibrado: não exibimos percentual." };
}

export type MarketCell =
  | { kind: "odds"; odds1: number; odds2: number }
  | { kind: "none"; label: string };

/** Market cell: decimal odds only for a fresh, tradeable CLOB quote of this fixture. */
export function marketCell(quote: QuoteResult | null | undefined, fixtureId: string, now: number): MarketCell {
  if (!quote || quote.matchId !== fixtureId) return { kind: "none", label: "Sem mercado" };
  // A failed read is built with empty books (status "suspended"): it says nothing about the market
  // itself, so it is labelled as the failure it is, before the suspended branch (review of audit Z1).
  if (quote.readFailed) return { kind: "none", label: MARKET_SHORT_LABEL.read_failed };
  if (quote.status === "suspended") return { kind: "none", label: "Mercado suspenso" };
  const state = priceState(quote, now, null);
  if (showsOdds(state) && quote.team1 && quote.team2 &&
      quote.team1.decimalOdds > 1 && quote.team2.decimalOdds > 1)
    return { kind: "odds", odds1: quote.team1.decimalOdds, odds2: quote.team2.decimalOdds };
  return { kind: "none", label: MARKET_SHORT_LABEL[state] };
}

export const formatDecimalOdds = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The user's preferred odds window for a pick (decimal odds, inclusive). */
export const ODDS_WINDOW = { min: 1.6, max: 2.2 } as const;

export type PickOddsView = {
  odd: number; inWindow: boolean;
  /** MAIN number (quant review round 2): "EV de mercado" = no-margin fair price of the picked
   * side (normalised midpoints of the same live book) / (ask + taker fee per share) − 1. With
   * no validated model correction (β = 0) this is the honest expected value: ~ −spread/2 − fee. */
  marketEv: number | null;
  /** Secondary, "modelo, não validado (β=0)": p × odd − 1 at the ask (gross) and after the taker fee (net). */
  ev: number | null; evNet: number | null;
  /** Smallest odd with EV >= 3% (the paper rule), gross and net of the fee. */
  minOdds: number | null; minOddsNet: number | null;
  /** The paper ledger's guards: when set, the card shows the reason instead of the EV number. */
  guard: "spread" | "divergence" | null;
  /** US$ offered at the picked side's best ask of the SAME live book the odd comes from
   * (shares × ask); null = "liquidez desconhecida". Does a stake fit the book? */
  askUsd: number | null;
  /** Picked-side book midpoint now minus at the first executable tick of the market
   * (`lineSince`); null when either is unknown. Display only. */
  lineMove: number | null; lineSince: string | null;
  /** fin-v1 verdict frozen when the pick was recorded (decision-time price); null = none recorded.
   * Shown as the financial condition, separate from the pick; never changes it. */
  financial?: FinVerdict | null;
};

/**
 * Odds view of an ALREADY chosen pick (the side comes only from the frozen
 * ledger pick or pickDisplay, never from the price). Returns the picked side's
 * fresh tradeable odd, whether it sits in the user's window, the market EV
 * (main number: fair price without margin / (ask + fee) − 1) and, secondary,
 * the model's expected value (probability × odd − 1), gross and net of the taker fee, with
 * the same spread/divergence guards as the paper ledger (`valueGuard`). A pick
 * already recorded in the ledger (any basis, ML and ensemble included) uses
 * its frozen `inputs.probability1`, oriented to the picked side.
 * Display only: never changes the pick or the ledger.
 */
export function pickOddsView(
  assessment: TransparentAssessment | null | undefined,
  market: MarketCell,
  window: { min: number; max: number } = ODDS_WINDOW,
  ctx: { frozen?: FrozenBotPick | null | undefined; quote?: QuoteResult | null | undefined; lineOpen?: OrientedLineOpen | undefined } = {},
): PickOddsView | null {
  if (market.kind !== "odds") return null;
  let side: "team1" | "team2" | null = null;
  let p = NaN;
  const frozen = ctx.frozen;
  if (frozen?.basis) {
    side = frozen.side;
    p = typeof frozen.probability === "number" ? frozen.probability : frozen.percent != null ? frozen.percent / 100 : NaN;
  } else {
    const pick = pickDisplay(assessment);
    if (!pick.side || (pick.tier !== "model" && pick.tier !== "consensus" && pick.tier !== "moderate")) return null;
    side = pick.side;
    p = assessment?.kind === "recorded_model" ? (side === "team1" ? assessment.probability1 : assessment.probability2) : NaN;
  }
  const odd = side === "team1" ? market.odds1 : market.odds2;
  if (!(odd > 1)) return null;
  const inWindow = odd >= window.min && odd <= window.max;
  const q = ctx.quote;
  const qs = q ? (side === "team1" ? q.team1 : q.team2) : null;
  // Liquidity and line movement come from the same live book as the odd (never choose anything).
  const askUsd = qs && Number.isFinite(qs.askSize) && qs.askSize > 0 && qs.ask > 0 && qs.ask < 1 ? qs.askSize * qs.ask : null;
  const exNow = qs ? executableSide({ ask: qs.ask, bid: qs.bid }) : null;
  const open = ctx.lineOpen ? (side === "team1" ? ctx.lineOpen.team1 : ctx.lineOpen.team2) : null;
  const move = exNow && open ? lineMove(open.mid, (exNow.ask + exNow.bid) / 2) : null;
  const book = { askUsd, lineMove: move, lineSince: move === null ? null : open!.at, financial: frozen?.financial ?? null };
  const ask = qs && qs.ask > 0 && qs.ask < 1 ? qs.ask : 1 / odd;
  const fair1 = q && q.team1 && q.team2 ? marketFair1({ ask: q.team1.ask, bid: q.team1.bid }, { ask: q.team2.ask, bid: q.team2.bid }) : null;
  const fair = fair1 === null ? null : side === "team1" ? fair1 : 1 - fair1;
  const spread = q && q.team1 && q.team2 ? (side === "team1" ? q.spread1 : q.spread2) : null;
  const marketEv = fair === null ? null : edgeNet(fair, ask);
  if (!(Number.isFinite(p) && p > 0 && p < 1)) {
    const guard: PickOddsView["guard"] = spread !== null && spread !== undefined && spread > BET_MAX_SPREAD + 1e-9 ? "spread" : null;
    return { odd, inWindow, marketEv, ev: null, evNet: null, minOdds: null, minOddsNet: null, guard, ...book };
  }
  let guard: PickOddsView["guard"] = null;
  if (q && q.team1 && q.team2) {
    const g = valueGuard(p, { spread: spread ?? Infinity, marketFair: fair });
    guard = g === "spread" || g === "divergence" ? g : null;
  }
  return { odd, inWindow, marketEv, ev: p / ask - 1, evNet: edgeNet(p, ask), minOdds: minOddsFor(p), minOddsNet: minOddsNetFor(p), guard, ...book };
}

/** The ONE value reading of a fixture's pick, shared by the Painel card, the Painel highlight
 * and the match page (designer review 2026-11-09: the three disagreed). Same inputs, same
 * output: `pickOddsView` over the fresh market cell, the frozen pick and the live book. */
export function pickValueView(
  insight: Pick<PregameInsight, "assessment" | "frozenBotPick"> | null | undefined,
  quote: QuoteResult | null | undefined,
  matchId: string,
  now: number,
  lineOpen?: OrientedLineOpen | undefined,
): PickOddsView | null {
  return pickOddsView(insight?.assessment, marketCell(quote, matchId, now), undefined,
    { frozen: insight?.frozenBotPick, quote, lineOpen });
}
