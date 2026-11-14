import type { PregameInsight } from "./engine/pregame";

export type BotPickVisual = {
  name: string;
  percent: number | null;
  /** Unrounded fraction from the recorded model, separate from display %. */
  recordedProbability?: number | null;
  /** Display context only; never stored as betting advice or stake. */
  kind: "frozen" | "validated" | "consensus" | "moderate" | "ml" | "ensemble" | "lean" | "experimental";
  title: string;
  /** Elite consensus sub-band (both models >= 70%). */
  elite?: boolean;
};

/** A render-only view. Persisted T-24h opinions always take precedence:
 * scores, odds and the current post-kickoff time NEVER choose a team.
 */
export function botPickVisual(args: {
  insight: PregameInsight | null | undefined;
  team1: string;
  team2: string;
  live: boolean;
  eligible: boolean;
}): BotPickVisual | null {
  const { insight, team1, team2, live, eligible } = args;
  const frozen = insight?.frozenBotPick;
  // Legacy opinions alone are NOT validated. A separate frozen model
  // forecast may coexist with an old opinion, but only the integrity-checked
  // recorded model qualifies, even after kickoff.
  if (!insight || !eligible) return null;
  // The pick already recorded in the official ledger (pregame_opinions) is THE
  // pick of this fixture. Show it as recorded, before and after kickoff, so a
  // later re-analysis (new ranking, new ML version, provider kickoff update)
  // can never make a counted pick vanish or change side when the game goes live.
  if (frozen?.basis) return ledgerPickVisual(frozen, team1, team2);
  // Since policy p8 (owner, 2026-11-11) a pick exists only once it is RECORDED, and it is recorded
  // only with a real Polymarket odd: nothing derived on the fly is shown as a pick any more.
  return null;
}

/** One pick per fixture: the pick recorded in the ledger (bot, ML or ensemble tier). */
export function unifiedPickVisual(bot: BotPickVisual | null, _ml: import("./engine/ml-pick").MlPickView | null = null,
  _ens: import("./engine/ensemble-pick").EnsemblePickView | null = null): BotPickVisual | null {
  // p8: a recorded ML or ensemble pick already arrives as the ledger pick (`botPickVisual`);
  // an unrecorded ML / ensemble forecast is never shown as a pick.
  return bot;
}

const TITLES = {
  consensus: "Alta confiança: dois modelos independentes (Elo registrado ≥60% e Elo V6 por tier ≥65%) concordam no mesmo lado, com amostra suficiente. WinRate separado.",
  moderate: "Palpite moderado: modelo pré-jogo com 60% ou mais e amostra suficiente, sem fonte independente. WinRate separado.",
  validated: "Palpite do modelo validado com evidência média ou alta.",
  ml: "Palpite do modelo de Machine Learning, gravado antes do jogo. WinRate próprio em Bot WinRate.",
  ensemble: "Palpite do ensemble calibrado (Elo + Glicko + contexto) com 65% ou mais, gravado antes do jogo; os outros modelos se abstiveram.",
  lean: "Inclinação (regra p11): jogo dos tiers S, 1, 2 ou 3 com odd na Polymarket, registrado mesmo abaixo dos limiares de confiança. Lado do Elo campeão (ou do ensemble, do ML ou da forma, nessa ordem); odds nunca escolhem. Baixa confiança. WinRate separado.",
} as const;

/** Render the recorded ledger pick exactly as frozen before kickoff. */
export function ledgerPickVisual(frozen: NonNullable<PregameInsight["frozenBotPick"]>, team1: string, team2: string): BotPickVisual {
  const kind = frozen.basis === "consensus" ? "consensus" : frozen.basis === "moderate" ? "moderate"
    : frozen.basis === "ml" ? "ml" : frozen.basis === "ensemble" ? "ensemble" : frozen.basis === "lean" ? "lean" : "validated";
  return {
    name: frozen.side === "team1" ? team1 : team2,
    percent: frozen.percent,
    recordedProbability: frozen.percent == null ? null : frozen.percent / 100,
    kind,
    elite: kind === "consensus" && frozen.elite === true,
    title: TITLES[kind] + " Registrado antes do jogo.",
  };
}
