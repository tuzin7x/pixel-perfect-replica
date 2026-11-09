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

/** Polymarket sports markets (CS2 included, `feeType: sports_fees_v2`) charge the
 * liquidity TAKER a fee per share of RATE x p x (1 - p), p = price paid
 * (docs.polymarket.com/trading/fees; 2,5% of the stake at p = 0,5). The existing
 * paper rule and the v2 banks stay gross; net versions are shown next to them,
 * and any NEW bank or rule uses the net edge (pre-registered 2026-11-09). */
export const POLYMARKET_TAKER_FEE_RATE = 0.05;
export function takerFeePerShare(p: number): number {
  return prob(p) === null ? NaN : POLYMARKET_TAKER_FEE_RATE * p * (1 - p);
}
/** Effective cost of one share bought at `ask`, taker fee included. */
export const netAsk = (ask: number) => ask + takerFeePerShare(ask);
/** Expected return per unit at the ask after the taker fee: p / (ask + fee(ask)) - 1. */
export function edgeNet(p: number, ask: number): number | null {
  if (prob(p) === null || prob(ask) === null) return null;
  return p / netAsk(ask) - 1;
}

/** The ONE value rule (bettor review 2026-11-09): EV = p x odd - 1 >= MIN_EDGE at the
 * executable odd, i.e. odd >= minOddsFor(p) = (1 + MIN_EDGE) / p. The old desk formula
 * 1 / (p - 0,03) is retired: it disagreed with the paper rule near the boundary. */
export const meetsMinEdge = (edge: number | null | undefined) => typeof edge === "number" && edge >= MIN_EDGE;
export const minOddsFor = (p: number): number | null => (prob(p) === null ? null : (1 + MIN_EDGE) / p);
/** Same rule net of the taker fee: the smallest decimal odd (1/ask) with edgeNet >= MIN_EDGE.
 * Smaller root a of R a^2 - (1 + R) a + p / (1 + MIN_EDGE) = 0, odd = 1 / a. */
export function minOddsNetFor(p: number): number | null {
  if (prob(p) === null) return null;
  const R = POLYMARKET_TAKER_FEE_RATE, c = p / (1 + MIN_EDGE);
  const a = ((1 + R) - Math.sqrt((1 + R) ** 2 - 4 * R * c)) / (2 * R);
  return a > 0 && a < 1 ? 1 / a : null;
}

/** Line-movement guard (pre-registered 2026-11-09): picked-side book midpoint at entry minus
 * its midpoint when the pick was recorded; LINE_AGAINST (2 pp) or more against the pick
 * (the market moved away from our side) flags the entry `line_against`. */
export const LINE_AGAINST = 0.02;
export function lineMove(refMid: number | null | undefined, nowMid: number | null | undefined): number | null {
  const a = prob(refMid), b = prob(nowMid);
  return a === null || b === null ? null : b - a;
}
export const lineAgainst = (move: number | null | undefined) => typeof move === "number" && move <= -LINE_AGAINST + 1e-9;
/** Picked-side midpoint frozen with the pick (`inputs.referenceQuote`), when it was executable. */
export function referenceMid(inputs: unknown): { mid: number; at: string } | null {
  const q = inputs && typeof inputs === "object" ? (inputs as { referenceQuote?: unknown }).referenceQuote : null;
  if (!q || typeof q !== "object") return null;
  const r = q as { bestAsk?: unknown; bestBid?: unknown; capturedAt?: unknown };
  const ex = executableSide({ ask: typeof r.bestAsk === "number" ? r.bestAsk : null, bid: typeof r.bestBid === "number" ? r.bestBid : null });
  return ex && typeof r.capturedAt === "string" ? { mid: (ex.ask + ex.bid) / 2, at: r.capturedAt } : null;
}

/** Paper entry policies (pre-registered 2026-11-09): `first_sight` = first executable book
 * after the pick (official series, the only one the banks read); `late_window` = one more
 * entry inside the fixed window T-90 to T-30 min, a comparison series only. */
export type EntryPolicy = "first_sight" | "late_window";
export const LATE_WINDOW_FROM_MS = 90 * 60_000;
export const LATE_WINDOW_TO_MS = 30 * 60_000;
/** The recorder decides before reading the book and inserts later, while the DB checks the
 * window at insert time: it keeps this margin at the T-30 edge so a valid row is never refused. */
export const LATE_WINDOW_SAFETY_MS = 3 * 60_000;
export function inLateWindow(kickoff: number, now: number, safetyMs = 0): boolean {
  const left = kickoff - now;
  return Number.isFinite(left) && left >= LATE_WINDOW_TO_MS + safetyMs && left <= LATE_WINDOW_FROM_MS;
}
/** The line guard flags only `late_window` entries: on `first_sight` it would change which
 * entries `controlada-v2` may bet (it bets only `would_bet`), i.e. a bank rule change. */
export const lineGuardApplies = (policy: EntryPolicy) => policy === "late_window";

export type ValueFlag = "spread" | "divergence" | "line_against";
export type ValueGuardInput = { spread: number; marketFair: number | null; lineMove?: number | null; lineGuard?: boolean };
/** Shared guard of the paper ledger and the card badge, first matching reason only: spread of
 * the picked side > BET_MAX_SPREAD, then |p - market fair| > MAX_DIVERGENCE (no fair price
 * counts as divergence), then (only when `lineGuard`) the line moved >= 2 pp against the pick. */
export function valueGuard(p: number, g: ValueGuardInput): ValueFlag | null {
  if (g.spread > BET_MAX_SPREAD + 1e-9) return "spread";
  if (g.marketFair === null || Math.abs(p - g.marketFair) > MAX_DIVERGENCE) return "divergence";
  if (g.lineGuard && lineAgainst(g.lineMove)) return "line_against";
  return null;
}

export type PaperEntry = {
  edge: number;            // p / ask - 1 (expected return per unit at the ask, gross of the taker fee)
  edgeNet: number;         // p / (ask + fee(ask)) - 1: display only, the existing rule stays gross
  kellyStake: number;      // fraction of bankroll, 1/4 Kelly capped; 0 unless wouldBet
  wouldBet: boolean;       // edge >= MIN_EDGE and no guard flag
  flag?: ValueFlag | null;
};

/** p = frozen model probability of the picked side, ask = executable price.
 * Optional guards (live-book entries): see `valueGuard`. */
export function paperEntry(p: number, ask: number, guard?: ValueGuardInput): PaperEntry | null {
  if (prob(p) === null || prob(ask) === null) return null;
  const odds = 1 / ask;
  const edge = p * odds - 1;
  const fullKelly = edge > 0 ? edge / (odds - 1) : 0;
  const kellyStake = Math.min(MAX_STAKE, Math.max(0, fullKelly * KELLY_FRACTION));
  const flag = guard ? valueGuard(p, guard) : null;
  const wouldBet = meetsMinEdge(edge) && !flag;
  // Kelly is the simulated stake of a BET: 0 whenever the entry is not one (auditor review 2026-11-09).
  return { edge, edgeNet: edgeNet(p, ask)!, kellyStake: wouldBet ? kellyStake : 0, wouldBet, flag };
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

/** Profit per 1 unit staked at the entry ask after the Polymarket taker fee (void = 0). */
export function unitPnlNet(outcome: "won" | "lost" | "void", entryAsk: number): number {
  if (outcome === "void") return 0;
  return outcome === "won" ? 1 / netAsk(entryAsk) - 1 : -1;
}
/** Closing-line value after the taker fee paid at entry: closing fair / (ask + fee) - 1. */
export function clvNet(entryAsk: number, closingFairP: number): number | null {
  if (prob(entryAsk) === null || prob(closingFairP) === null) return null;
  return closingFairP / netAsk(entryAsk) - 1;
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

export type PaperClvRow = { clv: unknown; would_bet: boolean | null; outcome: string | null; entry_source: string | null; market_fair: unknown; unit_pnl?: unknown;
  /** Missing on rows read before migration 0055: they are all `first_sight`. */
  entry_policy?: string | null; entry_ask?: unknown; closing_fair?: unknown } & Partial<NetRuleRow>;

/** Recorded columns the display-only net rule reads (no new column). */
export type NetRuleRow = { model_p: unknown; entry_ask: unknown; entry_bid: unknown; market_fair: unknown; flag: string | null;
  entry_policy?: string | null | undefined; line_move?: unknown };
const numOrNull = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
/** Display-only NET value rule (pre-registered 2026-11-09, round 2): edgeNet >= MIN_EDGE (after the
 * Polymarket taker fee) plus exactly the gross rule's guards (spread <= BET_MAX_SPREAD, |p - fair| <=
 * MAX_DIVERGENCE, and the line guard on `late_window` only), computed on read from the recorded
 * columns. A subset of `would_bet` (edgeNet < edge). Reference only: the v2 banks and the
 * recorded `would_bet` stay gross. */
export function wouldBetNet(r: NetRuleRow): boolean {
  const p = numOrNull(r.model_p), ask = numOrNull(r.entry_ask), bid = numOrNull(r.entry_bid);
  if (p === null || ask === null || bid === null || r.flag) return false;
  const e = edgeNet(p, ask);
  if (!meetsMinEdge(e)) return false;
  const fair = numOrNull(r.market_fair);
  return valueGuard(p, { spread: ask - bid, marketFair: fair !== null && Number.isFinite(fair) ? fair : null,
    lineMove: numOrNull(r.line_move), lineGuard: lineGuardApplies(policyOf(r)) }) === null;
}
/** `netMean`: mean CLV after the taker fee, over the rows of the group that carry entry ask and closing fair. */
export type ClvGroup = { n: number; mean: number | null; lo: number | null; hi: number | null; netMean?: number | null };
export const policyOf = (r: { entry_policy?: string | null | undefined }): EntryPolicy => (r.entry_policy === "late_window" ? "late_window" : "first_sight");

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

/** The net rule's series: `entries` counted entries marked by `wouldBetNet`, `n` of them with a closing
 * CLV (the net counter toward 150) and the mean/IC95 of their CLV NET of the taker fee. */
export type NetRuleSeries = { entries: number; n: number; mean: number | null; lo: number | null; hi: number | null };
export type ClvSeries = { all: ClvGroup; bets: ClvGroup; entries: number; betEntries: number; net: NetRuleSeries };
const meanOf = (v: readonly number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
function clvSeries(rows: readonly PaperClvRow[]): ClvSeries {
  const ok = rows.filter(countsAsEvidence);
  const group = (xs: readonly PaperClvRow[]): ClvGroup => {
    const v = xs.map((r) => Number(r.clv)).filter(Number.isFinite);
    const ci = bootMeanCi(v);
    const net = xs.map((r) => clvNet(Number(r.entry_ask), Number(r.closing_fair))).filter((x): x is number => x !== null && Number.isFinite(x));
    return { n: v.length, mean: meanOf(v), lo: ci?.lo ?? null, hi: ci?.hi ?? null, netMean: meanOf(net) };
  };
  const withClv = ok.filter((r) => r.clv !== null && r.clv !== undefined);
  const netOk = ok.filter((r) => wouldBetNet(r as NetRuleRow));
  const netV = netOk.filter((r) => r.clv !== null && r.clv !== undefined)
    .map((r) => clvNet(Number(r.entry_ask), Number(r.closing_fair))).filter((x): x is number => x !== null && Number.isFinite(x));
  const netCi = bootMeanCi(netV);
  return { all: group(withClv), bets: group(withClv.filter((r) => r.would_bet === true)),
    entries: ok.length, betEntries: ok.filter((r) => r.would_bet === true).length,
    net: { entries: netOk.length, n: netV.length, mean: meanOf(netV), lo: netCi?.lo ?? null, hi: netCi?.hi ?? null } };
}
/** Closing-line value (ask -> closing mid) of the counted entries: all of them and those the
 * ledger marks as bets. The top level is the OFFICIAL `first_sight` series (`bets.n` is the
 * counter toward the 150); `late` is the `late_window` comparison series, never counted. */
export function paperClvSummary(rows: readonly PaperClvRow[]): ClvSeries & { late: ClvSeries } {
  return { ...clvSeries(rows.filter((r) => policyOf(r) === "first_sight")),
    late: clvSeries(rows.filter((r) => policyOf(r) === "late_window")) };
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
  would_bet: boolean | null; edge: unknown } & Partial<Pick<NetRuleRow, "model_p" | "entry_bid" | "market_fair" | "line_move" | "entry_policy">>;
/** `betsNet`: of the `bets`, how many the display-only net rule (`wouldBetNet`) also keeps;
 * `lowEdgeNet` = bets that the taker fee pushes below 3% (bets = betsNet + lowEdgeNet). */
export type CutReasons = { total: number; bets: number; oldEntry: number; oddsBelowMin: number; shallow: number;
  spread: number; divergence: number; lineAgainst: number; lowEdge: number; betsNet: number; lowEdgeNet: number };
/** Why each paper candidate did NOT become a bet (bankroll review 2026-11-09), first matching
 * reason only, in the order the rules are applied, so a bank with 0 bets reads as "refusing
 * correctly" instead of "stopped". Minimum odds 1,50 and the US$ 10 depth mirror the bank rules. */
export function paperCutReasons(rows: readonly CutRow[], minOdds = 1.5, minDepthUsd = 10): CutReasons {
  const out: CutReasons = { total: rows.length, bets: 0, oldEntry: 0, oddsBelowMin: 0, shallow: 0, spread: 0, divergence: 0, lineAgainst: 0, lowEdge: 0,
    betsNet: 0, lowEdgeNet: 0 };
  for (const r of rows) {
    const ask = Number(r.entry_ask), size = r.entry_ask_size === null || r.entry_ask_size === undefined ? null : Number(r.entry_ask_size);
    if (r.entry_source !== "live_book") out.oldEntry++;
    else if (!(ask > 0) || 1 / ask < minOdds - 1e-9) out.oddsBelowMin++;
    else if (size === null || size * ask < minDepthUsd) out.shallow++;
    else if (r.flag === "spread") out.spread++;
    else if (r.flag === "divergence") out.divergence++;
    else if (r.flag === "line_against") out.lineAgainst++;
    else if (!(Number(r.edge) >= MIN_EDGE)) out.lowEdge++;
    else if (r.would_bet) {
      out.bets++;
      if (wouldBetNet({ model_p: r.model_p, entry_ask: r.entry_ask, entry_bid: r.entry_bid, market_fair: r.market_fair, flag: r.flag,
        entry_policy: r.entry_policy, line_move: r.line_move })) out.betsNet++;
      else out.lowEdgeNet++;
    }
    else out.lowEdge++;
  }
  return out;
}
