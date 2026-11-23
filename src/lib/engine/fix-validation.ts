/**
 * Validation of the fix index (owner 2026-11-23): for finished matches, the peak level the index reached against
 * what happened. A useful index shows, at higher levels, the money side winning more often and the underdog
 * winning more often than its opening price implied. Pure; small samples are labelled, never hidden.
 */
export interface FixPeak { matchId: string; score: number; level: "normal" | "atencao" | "suspeita" | "alta"; side: "A" | "B" | null; openA: number | null }
export interface FixOutcome { matchId: string; winner: "A" | "B" | null }
export interface FixValidationRow { level: FixPeak["level"]; matches: number; moneySideWon: number | null; underdogWon: number | null; underdogExpected: number | null }

const LEVELS: FixPeak["level"][] = ["normal", "atencao", "suspeita", "alta"];

export function validateFix(peaks: FixPeak[], outcomes: FixOutcome[]): { rows: FixValidationRow[]; total: number } {
  const won = new Map(outcomes.filter((o) => o.winner).map((o) => [o.matchId, o.winner!]));
  const done = peaks.filter((p) => won.has(p.matchId));
  const rows = LEVELS.map((level) => {
    const ps = done.filter((p) => p.level === level);
    const withSide = ps.filter((p) => p.side);
    const withOpen = ps.filter((p) => p.openA !== null && p.openA !== 0.5);
    const und = withOpen.map((p) => ({ dog: (p.openA! < 0.5 ? "A" : "B") as "A" | "B", price: Math.min(p.openA!, 1 - p.openA!), win: won.get(p.matchId)! }));
    return {
      level, matches: ps.length,
      moneySideWon: withSide.length ? withSide.filter((p) => won.get(p.matchId) === p.side).length / withSide.length : null,
      underdogWon: und.length ? und.filter((u) => u.win === u.dog).length / und.length : null,
      underdogExpected: und.length ? und.reduce((t, u) => t + u.price, 0) / und.length : null,
    };
  });
  return { rows, total: done.length };
}
