import { executableSide } from "@/lib/engine/value-ledger";

/**
 * Opening line of a fixture's Polymarket market, for the card's line-movement chip
 * (bettor review 2026-11-09, round 2). Display only: it never chooses a side, a
 * tier, a gate or a threshold, and it is not a model input.
 *
 * Keyed by TEAM id (not team1/team2), so a fixture whose team order changed in the
 * feed is re-oriented by the reader instead of showing the other side's move.
 */
export type LinePoint = { mid: number; at: string };
export type LineOpen = Record<string, LinePoint>;

export type LineTick = { observed_at: string; team1_id: string; team2_id: string; tradeable?: boolean | null;
  team1_ask: unknown; team1_bid: unknown; team2_ask: unknown; team2_bid: unknown };

const n = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));

/** Pure: for each team, the book midpoint of the FIRST tick where that side was executable
 * (tradeable, both prices, spread <= 0,10), in observation order. */
export function firstExecutableMids(ticks: readonly LineTick[]): LineOpen {
  const out: LineOpen = {};
  const sorted = [...ticks].sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  for (const t of sorted) {
    if (t.tradeable === false) continue;
    const sides: [string, unknown, unknown][] = [[t.team1_id, t.team1_ask, t.team1_bid], [t.team2_id, t.team2_ask, t.team2_bid]];
    for (const [team, ask, bid] of sides) {
      if (!team || out[team]) continue;
      const ex = executableSide({ ask: n(ask), bid: n(bid) });
      if (ex) out[team] = { mid: (ex.ask + ex.bid) / 2, at: t.observed_at };
    }
  }
  return out;
}

/** Pure: the opening line oriented to the fixture's CURRENT team1/team2 ids. */
export function orientLineOpen(open: LineOpen | null | undefined, team1Id: string | null | undefined, team2Id: string | null | undefined) {
  if (!open) return null;
  return { team1: (team1Id && open[team1Id]) || null, team2: (team2Id && open[team2Id]) || null };
}
export type OrientedLineOpen = ReturnType<typeof orientLineOpen>;
