import type { PregameInsight } from "./engine/pregame";
import { pickDisplay } from "./pick-display";
import { modelCell } from "./board-view";

export type BotPickVisual = {
  name: string;
  percent: number | null;
  /** Display context only; never stored as betting advice or stake. */
  kind: "frozen" | "validated" | "experimental";
  title: string;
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
  // Legacy frozen opinions are audit records, not proof of validated evidence.
  // Do not promote them into a visible recommendation.
  if (frozen) return null;
  // No stored opinion? Never manufacture a live pick retrospectively.
  if (live || !eligible || !insight) return null;
  const display = pickDisplay(insight.assessment);
  const side = display.side;
  if (!side) return null;
  const m = modelCell(insight.assessment, side);
  const percent = m.kind === "percent" ? m.value : null;
  return {
    name: side === "team1" ? team1 : team2,
    percent,
    kind: "validated",
    title: "Palpite do modelo validado com evidência média ou alta.",
  };
}
