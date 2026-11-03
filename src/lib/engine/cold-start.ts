/**
 * Cold-start reading of the walk-forward Elo for teams with little history.
 * Pure and reproducible; uses only Elo ratings built from finished series
 * (24h embargo, never odds). Output tiers:
 *  - "calibrated": >= minTraining resolved series overall and >= 5 per team.
 *    Elo probability shown (still labelled exploratory until registered).
 *  - "preliminary": both teams have >= 1 rated series but the full threshold
 *    is not met. Probability is shrunk to 50% with weight m/(m+K), m = the
 *    smaller sample. Only a directional lean is exposed; NO percentage.
 *  - "none": a team has zero rated series. No lean, no number.
 */
export const COLD_START_SHRINK_K = 10;
export const COLD_START_MIN_LEAN = 0.03;
export const FULL_MIN_TEAM_GAMES = 5;

export interface ColdStartInput {
  probability1: number;
  games1: number;
  games2: number;
  historicalSamples: number;
  minTraining?: number;
}

export interface ColdStartResult {
  tier: "calibrated" | "preliminary" | "none";
  lean: "team1" | "team2" | null;
  /** Only set for "calibrated". */
  probability1: number | null;
  /** Shrunk value used to decide the lean; internal, never displayed. */
  shrunk1: number;
  weight: number;
}

export function coldStartElo(input: ColdStartInput): ColdStartResult {
  const { probability1: raw, games1, games2, historicalSamples } = input;
  const minTraining = input.minTraining ?? 50;
  const m = Math.min(games1, games2);
  if (!Number.isFinite(raw) || m <= 0) {
    return { tier: "none", lean: null, probability1: null, shrunk1: 0.5, weight: 0 };
  }
  if (historicalSamples >= minTraining && m >= FULL_MIN_TEAM_GAMES) {
    const lean = Math.abs(raw - 0.5) >= COLD_START_MIN_LEAN ? (raw > 0.5 ? "team1" : "team2") : null;
    return { tier: "calibrated", lean, probability1: raw, shrunk1: raw, weight: 1 };
  }
  const weight = m / (m + COLD_START_SHRINK_K);
  const shrunk1 = 0.5 + weight * (raw - 0.5);
  const lean = Math.abs(shrunk1 - 0.5) >= COLD_START_MIN_LEAN ? (shrunk1 > 0.5 ? "team1" : "team2") : null;
  return { tier: "preliminary", lean, probability1: null, shrunk1, weight };
}
