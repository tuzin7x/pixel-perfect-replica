import type { PregameInsight } from "./engine/pregame";
import { pickDisplay } from "./pick-display";
import { modelCell } from "./board-view";
import { recordedSideProbability } from "./engine/transparent-assessment";

export type BotPickVisual = {
  name: string;
  percent: number | null;
  /** Unrounded fraction from the recorded model, separate from display %. */
  recordedProbability?: number | null;
  /** Display context only; never stored as betting advice or stake. */
  kind: "frozen" | "validated" | "consensus" | "moderate" | "ml" | "ensemble" | "experimental";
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
  if (live && insight.recordedPregameModel !== true) return null;
  if (frozen && insight.recordedPregameModel !== true) return null;
  const display = pickDisplay(insight.assessment);
  const side = display.side;
  if (!side) return null;
  const m = modelCell(insight.assessment, side);
  const percent = m.kind === "percent" ? m.value : null;
  const moderate = display.tier === "moderate";
  const consensus = display.tier === "consensus";
  return {
    name: side === "team1" ? team1 : team2,
    percent,
    recordedProbability:recordedSideProbability(insight.assessment?.kind,insight.assessment?.probability1,side),
    kind: consensus ? "consensus" : moderate ? "moderate" : "validated",
    elite: consensus && display.elite === true,
    title: consensus
      ? "Alta confiança: dois modelos independentes (Elo registrado ≥60% e Elo V6 por tier ≥65%) concordam no mesmo lado, com amostra suficiente. WinRate separado."
      : moderate
      ? "Palpite moderado: modelo pré-jogo com 60% ou mais e amostra suficiente, sem fonte independente. WinRate separado."
      : "Palpite do modelo validado com evidência média ou alta.",
  };
}

/** One pick per fixture: the bot's own pick wins; when the bot abstains, the
 * ML forecast (>= 60%, recorded before kickoff) fills the same cell. */
export function unifiedPickVisual(bot: BotPickVisual | null, ml: import("./engine/ml-pick").MlPickView | null,
  ens: import("./engine/ensemble-pick").EnsemblePickView | null = null): BotPickVisual | null {
  if (bot) return bot;
  if (!ml || !ml.name) {
    // Last fallback: the calibrated ensemble >= 65% (owner-approved tier).
    return ens ? { name: ens.name, percent: ens.percent, recordedProbability: ens.percent / 100, kind: "ensemble", title: TITLES.ensemble } : null;
  }
  return { name: ml.name, percent: ml.percent, recordedProbability: ml.percent / 100, kind: "ml",
    title: `Palpite do modelo de Machine Learning (${ml.version}), gravado antes do jogo. WinRate próprio em Bot WinRate.` };
}

const TITLES = {
  consensus: "Alta confiança: dois modelos independentes (Elo registrado ≥60% e Elo V6 por tier ≥65%) concordam no mesmo lado, com amostra suficiente. WinRate separado.",
  moderate: "Palpite moderado: modelo pré-jogo com 60% ou mais e amostra suficiente, sem fonte independente. WinRate separado.",
  validated: "Palpite do modelo validado com evidência média ou alta.",
  ml: "Palpite do modelo de Machine Learning, gravado antes do jogo. WinRate próprio em Bot WinRate.",
  ensemble: "Palpite do ensemble calibrado (Elo + Glicko + contexto) com 65% ou mais, gravado antes do jogo; os outros modelos se abstiveram.",
} as const;

/** Render the recorded ledger pick exactly as frozen before kickoff. */
export function ledgerPickVisual(frozen: NonNullable<PregameInsight["frozenBotPick"]>, team1: string, team2: string): BotPickVisual {
  const kind = frozen.basis === "consensus" ? "consensus" : frozen.basis === "moderate" ? "moderate"
    : frozen.basis === "ml" ? "ml" : frozen.basis === "ensemble" ? "ensemble" : "validated";
  return {
    name: frozen.side === "team1" ? team1 : team2,
    percent: frozen.percent,
    recordedProbability: frozen.percent == null ? null : frozen.percent / 100,
    kind,
    elite: kind === "consensus" && frozen.elite === true,
    title: TITLES[kind] + " Registrado antes do jogo.",
  };
}
