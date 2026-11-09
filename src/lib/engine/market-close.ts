/**
 * The ONE closing price of a fixture (pure; quant review round 2, 2026-11-09).
 *
 * Every "vs mercado" reader (the members' banner `market-reality.functions.ts`,
 * /modelos `lab-board.ts`, and the ML `vsMarket` report built in
 * `ml-platform.server.ts`) uses this rule, so the three numbers are measured
 * against the same price:
 *
 *   close = the LAST tradeable `polymarket_odds_ticks` row observed strictly
 *           before the REAL start (`matches.scheduled_at`, which the providers
 *           overwrite with the real start) and at most CLOSE_MAX_GAP_MS before
 *           it (same window as the paper ledger's close), whose two sides are
 *           real books (bid <= ask, spread <= 0,10), de-vigged
 *           (normalised midpoints, `fairFromBook`).
 *
 * Only when no tick qualifies, the `market_kickoff_snapshots` row (taken in
 * the last 30 min before the PLANNED kickoff) is the fallback, observed before
 * the real start, with the same book rule, and it is labelled "snapshot_t30"
 * so no screen presents it as the close. Evaluation only: never a model input.
 */
import { fairFromBook } from "./market-correction";

export const CLOSE_MAX_SPREAD = 0.1;
/** Same as `CLOSE_MAX_GAP_MS` of the paper ledger (value-ledger.server.ts): a quote older than this is not a close. */
export const CLOSE_MAX_GAP_MS = 30 * 60_000;

export type ClosingSource = "tick" | "snapshot_t30";
export const CLOSING_SOURCE_LABEL: Record<ClosingSource, string> = {
  tick: "último tick negociável antes do início real",
  snapshot_t30: "T-30 (snapshot de reserva)",
};

export type CloseQuote = {
  id?: number | string | null;
  match_id: string;
  observed_at: string;
  tradeable?: boolean | null;
  team1_id: string;
  team2_id: string;
  team1_ask: unknown; team1_bid: unknown; team2_ask: unknown; team2_bid: unknown;
};

export type MarketClose = {
  match_id: string;
  /** Orientation of `p1` (the quote's team slots). */
  team1_id: string; team2_id: string;
  /** No-margin fair probability of `team1_id`. */
  p1: number;
  observedAt: string;
  source: ClosingSource;
};

const num = (x: unknown): number | null => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

/** De-vigged P(team1) of one quote, null unless both sides are real books (spread <= 0,10). */
export function quoteFair1(q: Pick<CloseQuote, "team1_ask" | "team1_bid" | "team2_ask" | "team2_bid">): number | null {
  return fairFromBook({ ask1: num(q.team1_ask), bid1: num(q.team1_bid), ask2: num(q.team2_ask), bid2: num(q.team2_bid) }, CLOSE_MAX_SPREAD);
}

const ms = (x: string | number | null | undefined): number => (typeof x === "number" ? x : x ? Date.parse(x) : NaN);

/** Later observation wins; ties go to the larger id (deterministic). */
function later(a: CloseQuote, b: CloseQuote): boolean {
  const ta = Date.parse(a.observed_at), tb = Date.parse(b.observed_at);
  if (ta !== tb) return ta > tb;
  return String(a.id ?? "").localeCompare(String(b.id ?? ""), "en", { numeric: true }) > 0;
}

/**
 * Close of ONE fixture from its ticks: last tradeable tick with a real two-sided
 * book observed in [realStart − maxGapMs, realStart). Null when none qualifies.
 */
export function closingFromTicks(ticks: readonly CloseQuote[], realStart: string | number,
  opts: { maxGapMs?: number } = {}): MarketClose | null {
  const start = ms(realStart);
  if (!Number.isFinite(start)) return null;
  const gap = opts.maxGapMs ?? CLOSE_MAX_GAP_MS;
  let best: CloseQuote | null = null;
  let bestP: number | null = null;
  for (const t of ticks) {
    if (t.tradeable !== true) continue;
    const at = Date.parse(t.observed_at);
    if (!Number.isFinite(at) || !(at < start) || start - at > gap) continue;
    const p = quoteFair1(t);
    if (p === null) continue;
    if (!best || later(t, best)) { best = t; bestP = p; }
  }
  return best && bestP !== null
    ? { match_id: best.match_id, team1_id: best.team1_id, team2_id: best.team2_id, p1: bestP, observedAt: best.observed_at, source: "tick" }
    : null;
}

/** Fallback only: the last tradeable kickoff snapshot with a real book observed before the real start. */
export function closingFromSnapshots(snaps: readonly CloseQuote[], realStart: string | number): MarketClose | null {
  const start = ms(realStart);
  if (!Number.isFinite(start)) return null;
  let best: CloseQuote | null = null;
  let bestP: number | null = null;
  for (const s of snaps) {
    if (s.tradeable === false) continue;
    const at = Date.parse(s.observed_at);
    if (!Number.isFinite(at) || !(at < start)) continue;
    const p = quoteFair1(s);
    if (p === null) continue;
    if (!best || later(s, best)) { best = s; bestP = p; }
  }
  return best && bestP !== null
    ? { match_id: best.match_id, team1_id: best.team1_id, team2_id: best.team2_id, p1: bestP, observedAt: best.observed_at, source: "snapshot_t30" }
    : null;
}

/** Per fixture: tick close, else the labelled T-30 snapshot. `realStart` = `matches.scheduled_at`. */
export function closingPrices(fixtures: readonly { id: string; scheduled_at: string | null }[],
  ticks: readonly CloseQuote[], snapshots: readonly CloseQuote[] = [], opts: { maxGapMs?: number } = {}): Map<string, MarketClose> {
  const group = (xs: readonly CloseQuote[]) => {
    const g = new Map<string, CloseQuote[]>();
    for (const x of xs) { const a = g.get(x.match_id); if (a) a.push(x); else g.set(x.match_id, [x]); }
    return g;
  };
  const byTick = group(ticks), bySnap = group(snapshots);
  const out = new Map<string, MarketClose>();
  for (const f of fixtures) {
    if (!f.scheduled_at) continue;
    const c = closingFromTicks(byTick.get(f.id) ?? [], f.scheduled_at, opts) ?? closingFromSnapshots(bySnap.get(f.id) ?? [], f.scheduled_at);
    if (c) out.set(f.id, c);
  }
  return out;
}

/** Close P(team1) re-expressed for (team1, team2); null when the pairing differs. */
export function closeP1For(c: MarketClose | null | undefined, team1: string, team2: string): number | null {
  if (!c) return null;
  if (c.team1_id === team1 && c.team2_id === team2) return c.p1;
  if (c.team1_id === team2 && c.team2_id === team1) return 1 - c.p1;
  return null;
}

/** Close probability of one team (the picked side), null when the team is not in the quote. */
export function closePForTeam(c: MarketClose | null | undefined, teamId: string | null | undefined): number | null {
  if (!c || !teamId) return null;
  if (teamId === c.team1_id) return c.p1;
  if (teamId === c.team2_id) return 1 - c.p1;
  return null;
}

export function closeSourceCounts(closes: Iterable<MarketClose>): Record<ClosingSource, number> {
  const out: Record<ClosingSource, number> = { tick: 0, snapshot_t30: 0 };
  for (const c of closes) out[c.source]++;
  return out;
}

/**
 * PostgREST `or` filter selecting, per fixture, only the ticks inside its close
 * window [realStart − gap, realStart): the read touches the (match_id,
 * observed_at) index for a handful of rows per fixture, never a full scan.
 */
export function tickWindowFilter(fixtures: readonly { id: string; scheduled_at: string }[], gapMs: number = CLOSE_MAX_GAP_MS): string {
  return fixtures.map((f) => {
    const end = Date.parse(f.scheduled_at);
    if (!/^[0-9a-f-]{36}$/i.test(f.id) || !Number.isFinite(end)) throw new Error("Janela de fechamento inválida.");
    const from = new Date(end - gapMs).toISOString(), to = new Date(end).toISOString();
    return `and(match_id.eq.${f.id},observed_at.gte."${from}",observed_at.lt."${to}")`;
  }).join(",");
}
