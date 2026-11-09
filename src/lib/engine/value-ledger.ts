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
/** A bet also needs a tight book and agreement within 15 pp of the market:
 * when the bot disagreed with the market by more than that it went 7W-7L
 * (agents' review 2026-11-09), so those entries are recorded but never bet. */
export const BET_MAX_SPREAD = 0.05;
export const MAX_DIVERGENCE = 0.15;
/** Entries must use a book observed at most this long before recording. */
export const MAX_QUOTE_AGE_MS = 30 * 60_000;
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
  kellyStake: number;      // fraction of bankroll, 1/4 Kelly capped; 0 unless wouldBet
  wouldBet: boolean;       // edge >= MIN_EDGE and no guard flag
  flag?: "spread" | "divergence" | null;
};

/** p = frozen model probability of the picked side, ask = executable price.
 * Optional guards (live-book entries): spread of the picked side and the
 * market's fair probability of that side; a bet needs spread <= BET_MAX_SPREAD
 * and |p - fair| <= MAX_DIVERGENCE. */
export function paperEntry(p: number, ask: number, guard?: { spread: number; marketFair: number | null }): PaperEntry | null {
  if (prob(p) === null || prob(ask) === null) return null;
  const odds = 1 / ask;
  const edge = p * odds - 1;
  const fullKelly = edge > 0 ? edge / (odds - 1) : 0;
  const kellyStake = Math.min(MAX_STAKE, Math.max(0, fullKelly * KELLY_FRACTION));
  let flag: PaperEntry["flag"] = null;
  if (guard) {
    if (guard.spread > BET_MAX_SPREAD + 1e-9) flag = "spread";
    else if (guard.marketFair === null || Math.abs(p - guard.marketFair) > MAX_DIVERGENCE) flag = "divergence";
  }
  const wouldBet = edge >= MIN_EDGE && !flag;
  // Kelly is the simulated stake of a BET: 0 whenever the entry is not one (auditor review 2026-11-09).
  return { edge, kellyStake: wouldBet ? kellyStake : 0, wouldBet, flag };
}

/** Market fair probability of side 1 from both executable sides (midpoints normalised). */
export function marketFair1(s1: BookSide, s2: BookSide): number | null {
  const a = executableSide(s1), b = executableSide(s2);
  if (!a || !b) return null;
  const m1 = (a.ask + a.bid) / 2, m2 = (b.ask + b.bid) / 2;
  return m1 / (m1 + m2);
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

export type PaperClvRow = { clv: unknown; would_bet: boolean | null; outcome: string | null; entry_source: string | null; market_fair: unknown; unit_pnl?: unknown };
export type ClvGroup = { n: number; mean: number | null; lo: number | null; hi: number | null };

/** Deterministic percentile bootstrap IC95 of a mean (fixed seed, so every reader sees the same interval). */
export function bootMeanCi(xs: readonly number[], B = 2000, seed = 20261109): { lo: number; hi: number } | null {
  if (xs.length < 2) return null;
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += xs[Math.floor(rnd() * xs.length)]!;
    means.push(t / xs.length);
  }
  means.sort((a, b) => a - b);
  return { lo: means[Math.floor(0.025 * B)]!, hi: means[Math.ceil(0.975 * B) - 1]! };
}

/** The value track's evidence rule (AGENTS.md): >= 150 valid bets with closing CLV AND the
 * IC95 lower bound of the mean CLV above zero. Computed, never eyeballed (bankroll review). */
export const EVIDENCE_MIN_N = 150;
export type EvidenceGate = "amostra" | "passou" | "nao_passou";
export function evidenceGate(g: ClvGroup): EvidenceGate {
  if (g.n < EVIDENCE_MIN_N) return "amostra";
  return g.lo !== null && g.lo > 0 ? "passou" : "nao_passou";
}
/** Rows that count as evidence (auditor review 2026-11-09): priced from the live
 * book with the market fair recorded (not a stale pick quote), and not void. */
export const countsAsEvidence = (r: PaperClvRow) =>
  r.entry_source === "live_book" && r.market_fair !== null && r.market_fair !== undefined && r.outcome !== "void";

/** Closing-line value (ask -> closing mid) of the counted entries: all of them and
 * those the ledger marks as bets; `bets.n` is the counter toward the 150. */
export function paperClvSummary(rows: readonly PaperClvRow[]): { all: ClvGroup; bets: ClvGroup; entries: number; betEntries: number } {
  const ok = rows.filter(countsAsEvidence);
  const group = (xs: readonly PaperClvRow[]): ClvGroup => {
    const v = xs.map((r) => Number(r.clv)).filter(Number.isFinite);
    const ci = bootMeanCi(v);
    return { n: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, lo: ci?.lo ?? null, hi: ci?.hi ?? null };
  };
  const withClv = ok.filter((r) => r.clv !== null && r.clv !== undefined);
  return { all: group(withClv), bets: group(withClv.filter((r) => r.would_bet === true)),
    entries: ok.length, betEntries: ok.filter((r) => r.would_bet === true).length };
}

export type CoverageRow = { hasPaper: boolean; status: string; ticks: number };
export type PaperCoverage = { n: number; covered: number; share: number | null;
  missing: { noMarket: number; postponedOrCancelled: number; noExecutablePrice: number } };
/** How many official picks got a paper entry, and why the others did not (auditor review 2026-11-09):
 * no Polymarket market at all, fixture postponed/cancelled, or a market whose book never offered an
 * executable price (spread <= 0,10, fresh) while the pick was open. */
export function paperCoverage(rows: readonly CoverageRow[]): PaperCoverage {
  const missing = { noMarket: 0, postponedOrCancelled: 0, noExecutablePrice: 0 };
  let covered = 0;
  for (const r of rows) {
    if (r.hasPaper) { covered++; continue; }
    if (r.status === "postponed" || r.status === "cancelled") missing.postponedOrCancelled++;
    else if (r.ticks === 0) missing.noMarket++;
    else missing.noExecutablePrice++;
  }
  return { n: rows.length, covered, share: rows.length ? covered / rows.length : null, missing };
}

export type CutRow = { entry_source: string | null; entry_ask: unknown; entry_ask_size: unknown; flag: string | null;
  would_bet: boolean | null; edge: unknown };
export type CutReasons = { total: number; bets: number; oldEntry: number; oddsBelowMin: number; shallow: number;
  spread: number; divergence: number; lowEdge: number };
/** Why each paper candidate did NOT become a bet (bankroll review 2026-11-09), first matching
 * reason only, in the order the rules are applied, so a bank with 0 bets reads as "refusing
 * correctly" instead of "stopped". Minimum odds 1,50 and the US$ 10 depth mirror the bank rules. */
export function paperCutReasons(rows: readonly CutRow[], minOdds = 1.5, minDepthUsd = 10): CutReasons {
  const out: CutReasons = { total: rows.length, bets: 0, oldEntry: 0, oddsBelowMin: 0, shallow: 0, spread: 0, divergence: 0, lowEdge: 0 };
  for (const r of rows) {
    const ask = Number(r.entry_ask), size = r.entry_ask_size === null || r.entry_ask_size === undefined ? null : Number(r.entry_ask_size);
    if (r.entry_source !== "live_book") out.oldEntry++;
    else if (!(ask > 0) || 1 / ask < minOdds - 1e-9) out.oddsBelowMin++;
    else if (size === null || size * ask < minDepthUsd) out.shallow++;
    else if (r.flag === "spread") out.spread++;
    else if (r.flag === "divergence") out.divergence++;
    else if (!(Number(r.edge) >= MIN_EDGE)) out.lowEdge++;
    else if (r.would_bet) out.bets++;
    else out.lowEdge++;
  }
  return out;
}
