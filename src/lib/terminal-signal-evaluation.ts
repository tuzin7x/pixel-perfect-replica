import type { Database } from "@/integrations/supabase/types";
import { wilson } from "./engine/calibration";
import { isCompleteSeriesScore } from "./engine/series";
import { INITIAL_SIGNAL_VERSION, type InitialSignal } from "@/features/terminal/lib/terminal-initial-signal";

export type TerminalEvaluationFixture = Pick<
  Database["public"]["Tables"]["matches"]["Row"],
  | "id"
  | "status"
  | "scheduled_at"
  | "updated_at"
  | "format"
  | "team1_id"
  | "team2_id"
  | "team1_score"
  | "team2_score"
  | "winner_team_id"
>;
export type TerminalSignalEvaluation = {
  recorded: number;
  duplicates: number;
  pending: number;
  excluded: number;
  evaluated: number;
  hits: number;
  hitRate: number | null;
  hitRateCi: { lo: number; hi: number } | null;
  signalBrier: number | null;
  openingBrier: number | null;
  signalLogLoss: number | null;
  openingLogLoss: number | null;
  calibration: Array<{
    lo: number;
    hi: number;
    n: number;
    meanPrice: number | null;
    hitRate: number | null;
  }>;
  paper: {
    n: number;
    stakeUsd: number;
    pnlUsd: number;
    roi: number;
    curve: Array<{ at: string; pnlUsd: number }>;
  } | null;
};
type EvaluatedRow = {
  price: number;
  opening: number;
  won: boolean;
  book: number;
  availableAt: number;
};
const time = (value: string | null | undefined) => Date.parse(value ?? "");
const price = (value: number) => Number.isFinite(value) && 0 < value && value < 1;
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function prospective(signal: InitialSignal) {
  const observed = time(signal.observed_at),
    recorded = time(signal.recorded_at);
  const kickoff = time(signal.scheduled_at),
    marketStart = time(signal.market_start_at),
    fetched = time(signal.fetched_at);
  return (
    [observed, recorded, kickoff, marketStart, fetched].every(Number.isFinite) &&
    fetched <= observed &&
    observed <= recorded &&
    recorded < Math.min(kickoff, marketStart) &&
    Math.abs(kickoff - marketStart) <= 15 * 60_000 &&
    signal.rule_version === INITIAL_SIGNAL_VERSION &&
    signal.source_id === "polymarket" &&
    /^0x[0-9a-f]{64}$/.test(signal.condition_id) &&
    ["BO1", "BO3", "BO5"].includes(signal.format) &&
    !!signal.team1_id &&
    !!signal.team2_id &&
    signal.team1_id !== signal.team2_id &&
    [signal.team1_id, signal.team2_id].includes(signal.selected_team_id) &&
    Number.isInteger(signal.score) &&
    signal.score >= 70 &&
    signal.score <= 100 &&
    [
      signal.book_price,
      signal.opening_team1_mid,
      signal.opening_team2_mid,
      signal.quote_team1_mid,
      signal.quote_team2_mid,
    ].every(price) &&
    Number.isFinite(1 / signal.book_price)
  );
}

/** Read-time evaluation only, never settlement. Opening and decision share one
 * complete sample. `recorded = duplicates + pending + excluded + evaluated`.
 * Paper returns are a gross $1 simulation, without fees, slippage or CLV.
 */
export function evaluateTerminalSignals(
  signals: readonly InitialSignal[],
  fixtures: readonly TerminalEvaluationFixture[],
  asOf: number,
): TerminalSignalEvaluation {
  const result: TerminalSignalEvaluation = {
    recorded: signals.length,
    duplicates: 0,
    pending: 0,
    excluded: 0,
    evaluated: 0,
    hits: 0,
    hitRate: null,
    hitRateCi: null,
    signalBrier: null,
    openingBrier: null,
    signalLogLoss: null,
    openingLogLoss: null,
    calibration: Array.from({ length: 10 }, (_, index) => ({
      lo: index / 10,
      hi: (index + 1) / 10,
      n: 0,
      meanPrice: null,
      hitRate: null,
    })),
    paper: null,
  };
  const fixtureById = new Map<string, TerminalEvaluationFixture | null>();
  for (const fixture of fixtures)
    fixtureById.set(fixture.id, fixtureById.has(fixture.id) ? null : fixture);
  const available = signals
    .filter((signal) => {
      if (
        !Number.isFinite(asOf) ||
        !signal.match_id ||
        !Number.isFinite(time(signal.recorded_at)) ||
        time(signal.recorded_at) > asOf
      ) {
        result.excluded++;
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        time(a.recorded_at) - time(b.recorded_at) || compareText(a.condition_id, b.condition_id),
    );
  const seen = new Set<string>();
  const rows: EvaluatedRow[] = [];
  for (const signal of available) {
    if (seen.has(signal.match_id)) {
      result.duplicates++;
      continue;
    }
    seen.add(signal.match_id);
    // Choose the first available row BEFORE any quality/outcome filtering.
    if (!prospective(signal)) {
      result.excluded++;
      continue;
    }
    const fixture = fixtureById.get(signal.match_id);
    const updated = time(fixture?.updated_at);
    if (!fixture || !Number.isFinite(updated) || updated > asOf) {
      result.pending++;
      continue;
    }
    if (fixture.status === "cancelled") {
      result.excluded++;
      continue;
    }
    const kickoff = time(fixture.scheduled_at);
    if (!Number.isFinite(kickoff) || !fixture.format || !fixture.team1_id || !fixture.team2_id) {
      result.pending++;
      continue;
    }
    const samePair =
      (fixture.team1_id === signal.team1_id && fixture.team2_id === signal.team2_id) ||
      (fixture.team1_id === signal.team2_id && fixture.team2_id === signal.team1_id);
    if (!samePair || fixture.format !== signal.format || kickoff !== time(signal.scheduled_at)) {
      result.excluded++;
      continue;
    }
    if (fixture.status !== "finished") {
      result.pending++;
      continue;
    }
    if (!isCompleteSeriesScore(fixture) || !fixture.winner_team_id) {
      result.pending++;
      continue;
    }
    const winner =
      fixture.team1_score! > fixture.team2_score! ? fixture.team1_id : fixture.team2_id;
    if (fixture.winner_team_id !== winner || updated < kickoff) {
      result.excluded++;
      continue;
    }
    const selectedFirst = signal.selected_team_id === signal.team1_id;
    const implied = (first: number, second: number) =>
      (selectedFirst ? first : second) / (first + second);
    const p = implied(signal.quote_team1_mid, signal.quote_team2_mid);
    const opening = implied(signal.opening_team1_mid, signal.opening_team2_mid);
    if (!price(p) || !price(opening)) {
      result.excluded++;
      continue;
    }
    rows.push({
      price: p,
      opening,
      won: signal.selected_team_id === winner,
      book: signal.book_price,
      availableAt: updated,
    });
  }
  result.evaluated = rows.length;
  if (!rows.length) return result;
  result.hits = rows.filter((row) => row.won).length;
  result.hitRate = result.hits / rows.length;
  result.hitRateCi = wilson(result.hits, rows.length);
  const mean = (fn: (row: EvaluatedRow) => number) =>
    rows.reduce((sum, row) => sum + fn(row), 0) / rows.length;
  const loss = (p: number, won: boolean) => (won ? -Math.log(p) : -Math.log1p(-p));
  result.signalBrier = mean((row) => (row.price - Number(row.won)) ** 2);
  result.openingBrier = mean((row) => (row.opening - Number(row.won)) ** 2);
  result.signalLogLoss = mean((row) => loss(row.price, row.won));
  result.openingLogLoss = mean((row) => loss(row.opening, row.won));
  for (const bin of result.calibration) {
    const sample = rows.filter((row) => row.price >= bin.lo && row.price < bin.hi);
    bin.n = sample.length;
    if (!sample.length) continue;
    bin.meanPrice = sample.reduce((sum, row) => sum + row.price, 0) / sample.length;
    bin.hitRate = sample.filter((row) => row.won).length / sample.length;
  }
  if (rows.length >= 150) {
    const byTime = new Map<number, number>();
    for (const row of rows)
      byTime.set(
        row.availableAt,
        (byTime.get(row.availableAt) ?? 0) + (row.won ? 1 / row.book - 1 : -1),
      );
    let cumulative = 0;
    const curve = [...byTime]
      .sort(([a], [b]) => a - b)
      .map(([at, pnl]) => ({ at: new Date(at).toISOString(), pnlUsd: (cumulative += pnl) }));
    result.paper = {
      n: rows.length,
      stakeUsd: rows.length,
      pnlUsd: cumulative,
      roi: cumulative / rows.length,
      curve,
    };
  }
  return result;
}
