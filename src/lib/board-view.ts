import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { priceState, showsOdds, type PriceState } from "@/lib/polymarket/odds-board";
import { pickDisplay } from "@/lib/pick-display";

/** Short card labels; the Odds CS2 page keeps the long PRICE_LABEL texts. */
export const MARKET_SHORT_LABEL: Record<PriceState, string> = {
  tradeable: "Negociável", stale: "Preço desatualizado", wide_spread: "Spread largo",
  one_sided: "Só um lado", no_book: "Sem livro", resolved: "Encerrado",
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

/**
 * Odds view of an ALREADY chosen pick (the side comes only from pickDisplay,
 * never from the price). Returns the picked side's fresh tradeable odd,
 * whether it sits in the user's window and the model's expected value
 * (probability × odd − 1). Display only: never changes the pick or ledger.
 */
export function pickOddsView(
  assessment: TransparentAssessment | null | undefined,
  market: MarketCell,
  window: { min: number; max: number } = ODDS_WINDOW,
): { odd: number; inWindow: boolean; ev: number | null } | null {
  const pick = pickDisplay(assessment);
  if (!pick.side || (pick.tier !== "model" && pick.tier !== "consensus" && pick.tier !== "moderate") || market.kind !== "odds") return null;
  const odd = pick.side === "team1" ? market.odds1 : market.odds2;
  if (!(odd > 1)) return null;
  const p = assessment?.kind === "recorded_model"
    ? (pick.side === "team1" ? assessment.probability1 : assessment.probability2) : NaN;
  const ev = Number.isFinite(p) && p > 0 && p < 1 ? p * odd - 1 : null;
  return { odd, inWindow: odd >= window.min && odd <= window.max, ev };
}
