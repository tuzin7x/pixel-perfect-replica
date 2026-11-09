/**
 * Paper value-betting ledger (owner decision 2026-11-08, pure).
 *
 * A paper bet freezes, before kickoff, the EXECUTABLE price a person could have
 * taken right then for the side the bot recorded (`pregame_opinions`): the
 * Polymarket best ask of that side with a sane book (spread <= MAX_SPREAD).
 * Stake is simulated (1/4 Kelly, capped): nothing is wagered for real.
 * After kickoff the closing fair price (book midpoint of the last pre-start
 * tick) gives the closing-line value; the official result gives the P&L.
 *
 * The model probability is the one frozen in the pick; odds never change it.
 */
export const MAX_SPREAD = 0.10;
export const MIN_EDGE = 0.03;
export const KELLY_FRACTION = 0.25;
export const MAX_STAKE = 0.02;

export type BookSide = { ask: number | null; bid: number | null };

const prob = (x: unknown): number | null =>
  typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null;

/** Executable entry for one side: needs both prices and a spread <= MAX_SPREAD. */
export function executableSide(side: BookSide): { ask: number; bid: number; spread: number } | null {
  const ask = prob(side.ask), bid = prob(side.bid);
  if (ask === null || bid === null || bid > ask) return null;
  const spread = ask - bid;
  return spread <= MAX_SPREAD + 1e-9 ? { ask, bid, spread } : null;
}

export type PaperEntry = {
  edge: number;            // p / ask - 1 (expected return per unit at the ask)
  kellyStake: number;      // fraction of bankroll, 1/4 Kelly capped; 0 when no edge
  wouldBet: boolean;       // edge >= MIN_EDGE
};

/** p = frozen model probability of the picked side, ask = executable price. */
export function paperEntry(p: number, ask: number): PaperEntry | null {
  if (prob(p) === null || prob(ask) === null) return null;
  const odds = 1 / ask;
  const edge = p * odds - 1;
  const fullKelly = edge > 0 ? edge / (odds - 1) : 0;
  const kellyStake = Math.min(MAX_STAKE, Math.max(0, fullKelly * KELLY_FRACTION));
  return { edge, kellyStake, wouldBet: edge >= MIN_EDGE };
}

/** Closing fair probability of the picked side from its last pre-start book. */
export function closingFair(side: BookSide): number | null {
  const ex = executableSide(side);
  return ex ? (ex.ask + ex.bid) / 2 : null;
}

/** Closing-line value: > 0 means we bought below the closing fair price. */
export function clv(entryAsk: number, closingFairP: number): number | null {
  if (prob(entryAsk) === null || prob(closingFairP) === null) return null;
  return closingFairP / entryAsk - 1;
}

/** Profit per 1 unit staked at the entry ask (void = 0). */
export function unitPnl(outcome: "won" | "lost" | "void", entryAsk: number): number {
  if (outcome === "void") return 0;
  return outcome === "won" ? 1 / entryAsk - 1 : -1;
}

/** Picked-side probability from a frozen opinion (probability1 is team1's). */
export function pickedSideProbability(o: { team1_id: string; team2_id: string; picked_team_id: string | null;
  inputs?: { probability1?: unknown } | null }): number | null {
  const p1 = prob(o.inputs?.probability1);
  if (p1 === null || !o.picked_team_id) return null;
  if (o.picked_team_id === o.team1_id) return p1;
  if (o.picked_team_id === o.team2_id) return 1 - p1;
  return null;
}
