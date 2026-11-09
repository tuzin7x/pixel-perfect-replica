/**
 * Fictitious bankrolls (owner decision 2026-11-09), pure rules.
 *
 * Every bank starts at US$ 50 and bets only on official recorded picks whose
 * paper entry (`value_bets_paper`: executable Polymarket ask frozen before
 * kickoff) pays decimal odds >= MIN_ODDS. Nothing is wagered for real.
 * Available = 50 + settled P&L - stakes still open. A rule change is a new
 * bank id, never an edit of the old one.
 *
 * v1 (archived 2026-11-09, no new bets; open bets still settle):
 *  - "agressiva-v1": every eligible pick; max(US$ 10, 20% of available).
 *  - "controlada-v1": 1/4 Kelly (<= 2%) whenever edge > 0.
 *  The bank manager's review found v1 accepted entries the current rules
 *  refuse (quotes 6-8 h old, unknown depth, edge < 3%, 100% exposure).
 *
 * v2 (active since 2026-11-09, owner: "do everything the agents say"):
 *  - both: only entries priced from the live book with a known size
 *    (`live_book`), at most MAX_ENTRY_AGE_MS old when the bet is placed, and
 *    never above what the best ask could fill (size x ask);
 *  - "agressiva-v2": every eligible pick; max(US$ 10, 20% of available), but
 *    stakes in play never exceed AGGRESSIVE_MAX_EXPOSURE of the balance.
 *    Since round 2 it is presented as the CONTROL (the cost of betting every
 *    pick without an edge): net ROI first, its own CLV, no stop rule;
 *  - "controlada-v2": only entries the paper ledger marks `would_bet` (edge
 *    >= 3%, tight book, agreement with the market); 1/4 Kelly (<= 2%) of the
 *    available balance; at most CONTROLLED_DAILY_CAP of the balance staked on
 *    fixtures kicking off the same UTC day.
 *
 * v3 (bank manager round 2, pre-registered in docs/agents/diario-decisoes.md,
 * migration 0130): "controlada-v3" prices with the MARKET, not the model:
 * p = sigmoid(logit(m) + sum beta_k x_k), m = no-margin fair of the same live
 * book (`v3MarketFair`), beta frozen at "beta0" (all 0, so p = m); bets only
 * when the edge NET of the Polymarket taker fee is >= 3%; 1/4 Kelly on the net
 * odd (<= 2%), 6% per UTC day, one bet per fixture, P&L net of the fee, and a
 * max drawdown of 20% stops it for good (the DB trigger enforces all of it).
 * With beta0 it never bets (m <= mid/0,98 <= ask/0,98, edge < 2,1%).
 */
import { bootMeanCi, clvNet, countsAsEvidence, evidenceGate, netAsk, type EvidenceGate, type PaperClvRow } from "./value-ledger";

export const BANK_START = 50;
export const MIN_ODDS = 1.5;
export type BankId = "agressiva-v1" | "controlada-v1" | "agressiva-v2" | "controlada-v2" | "controlada-v3";
export type BankDef = { id: BankId; label: string; rule: string; active: boolean;
  /** Short name for one-line summaries. */
  short?: string;
  /** Number-free chip next to "fictício". */
  tag?: string;
  /** The control bank: no stop rule, net ROI first (round 2). */
  control?: boolean;
  /** The stop rule is enforced by the DB trigger (not just displayed). */
  stopEnforced?: boolean;
  /** Balance and P&L are already net of the Polymarket taker fee. */
  netPnl?: boolean;
  /** Share of the balance the bank may stake per UTC kickoff day, ONLY where the DB trigger enforces it
   * (guard_bank_bet: controlada-v2 and controlada-v3). Drives the "Apostado hoje" line (D3). */
  dailyCap?: number };
export const CONTROLLED_DAILY_CAP = 0.06;
export const BANKS: BankDef[] = [
  { id: "agressiva-v2", label: "Controle: custo de apostar todo palpite sem vantagem", short: "Agressiva (controle)", active: true, control: true,
    tag: "controle",
    rule: "Mínimo US$ 10 ou 20% do saldo; todo palpite com odd ≥ 1,50; no máximo 50% do saldo em jogo; só preço ao vivo com liquidez." },
  { id: "controlada-v2", label: "Banca Controlada", short: "Controlada", active: true, tag: "sem vantagem validada", dailyCap: CONTROLLED_DAILY_CAP,
    rule: "1/4 de Kelly (máx. 2%) só com valor ≥ 3% e mercado de acordo; teto de 6% do saldo por dia; odd ≥ 1,50; só preço ao vivo com liquidez." },
  { id: "controlada-v3", label: "Controlada v3 (preço do mercado)", short: "Controlada v3", active: true, stopEnforced: true, netPnl: true,
    dailyCap: CONTROLLED_DAILY_CAP,
    tag: "β = 0: não aposta sem informação validada",
    rule: "Probabilidade = preço justo do mercado corrigido por β congelado (beta0: β = 0); só aposta com valor líquido da taxa ≥ 3%; 1/4 de Kelly na odd líquida (máx. 2%), 6% do saldo por dia, 1 aposta por jogo; odd ≥ 1,50; para de vez com queda de 20% do pico." },
  { id: "agressiva-v1", label: "Agressiva v1", active: false, rule: "Regras antigas (até 09/11): aceitava preço antigo e 100% do saldo em jogo." },
  { id: "controlada-v1", label: "Controlada v1", active: false, rule: "Regras antigas (até 09/11): apostava com qualquer valor positivo." },
];
export const ACTIVE_BANKS = BANKS.filter((b) => b.active);
export const bankDef = (id: BankId) => BANKS.find((b) => b.id === id)!;
export const AGGRESSIVE_MIN_STAKE = 10;
export const AGGRESSIVE_FRACTION = 0.2;
export const AGGRESSIVE_MAX_EXPOSURE = 0.5;
export const CONTROLLED_MIN_STAKE = 0.5;
export const MAX_ENTRY_AGE_MS = 30 * 60_000;

/** "Apostado hoje" of one bank: stake on fixtures kicking off today (UTC) against its declared daily cap;
 * null for banks without one (agressiva, archived controlada-v1), so no screen shows a cap the trigger does not enforce. */
export function bankToday(def: Pick<BankDef, "dailyCap">, balance: number, stakedToday: number): { staked: number; cap: number } | null {
  if (!def.dailyCap) return null;
  return { staked: Math.round(stakedToday * 100) / 100, cap: Math.round(balance * def.dailyCap * 100) / 100 };
}

const money = (x: number) => Math.floor(x * 100) / 100;
const isAggressive = (b: BankId) => b.startsWith("agressiva");

export type PaperEntryLite = {
  entryAsk: number; kellyStake: number; edge: number; askSize?: number | null;
  /** v2 only: entry provenance and freshness, and the paper ledger's own bet verdict. */
  source?: string | null; observedAt?: string | null; wouldBet?: boolean | null;
  /** v3 only: the rest of the same live book (picked bid, the other side) and the recorded fair. */
  entryBid?: number | null; oppAsk?: number | null; oppBid?: number | null; marketFair?: number | null;
};
/** v2+: the bank's current settled balance, stakes in play, and stakes already on this kickoff day.
 * v3 also: whether the bank already has a bet on this fixture and its max drawdown so far. */
export type BankContext = { now: number; balance: number; open: number; dayStaked: number;
  fixtureTaken?: boolean; maxDrawdown?: number };

/** Decimal odds of an entry at the executable ask. */
export const entryOdds = (ask: number) => 1 / ask;

/** Kelly fraction of a recorded paper row: ONLY rows marked `would_bet` carry a stake (round 2:
 * three legacy first-sight rows have Kelly > 0 with would_bet = false). Every reader uses this. */
export const kellyOf = (r: { would_bet?: boolean | null; kelly_stake?: unknown }) =>
  r.would_bet === true && Number.isFinite(Number(r.kelly_stake)) ? Math.max(0, Number(r.kelly_stake)) : 0;

const freshLiveBook = (e: PaperEntryLite, ctx: BankContext) => {
  if (e.source !== "live_book" || !(typeof e.askSize === "number" && Number.isFinite(e.askSize))) return false;
  const age = ctx.now - Date.parse(e.observedAt ?? "");
  return age >= -60_000 && age <= MAX_ENTRY_AGE_MS;
};

/** Stake for one bank on one paper entry, or null when it does not bet. */
export function bankStake(bank: BankId, available: number, e: PaperEntryLite, ctx?: BankContext): number | null {
  if (bank === "controlada-v3") return ctx ? v3Stake(available, e, ctx)?.stake ?? null : null;
  if (!(e.entryAsk > 0 && e.entryAsk < 1) || entryOdds(e.entryAsk) < MIN_ODDS - 1e-9) return null;
  if (!(available > 0)) return null;
  const v2 = bank.endsWith("-v2");
  if (v2) {
    if (!ctx || !freshLiveBook(e, ctx)) return null;
  }
  const depth = typeof e.askSize === "number" && Number.isFinite(e.askSize) ? e.askSize * e.entryAsk : Infinity;
  if (isAggressive(bank)) {
    if (available < AGGRESSIVE_MIN_STAKE) return null;
    let cap = Math.min(available, depth);
    if (v2) cap = Math.min(cap, AGGRESSIVE_MAX_EXPOSURE * ctx!.balance - ctx!.open);
    const s = money(Math.min(cap, Math.max(AGGRESSIVE_MIN_STAKE, AGGRESSIVE_FRACTION * available)));
    return s >= AGGRESSIVE_MIN_STAKE ? s : null;
  }
  if (!(e.edge > 0) || !(e.kellyStake > 0)) return null;
  // A Kelly stake exists only on a `would_bet` row (legacy rows carry Kelly > 0 without it).
  if (e.wouldBet === false || (v2 && e.wouldBet !== true)) return null;
  let cap = depth;
  if (v2) cap = Math.min(cap, CONTROLLED_DAILY_CAP * ctx!.balance - ctx!.dayStaked);
  const s = money(Math.min(cap, e.kellyStake * available));
  return s >= CONTROLLED_MIN_STAKE ? s : null;
}

// controlada-v3 (market prior)
/** Frozen coefficients of the v3 market correction. "beta0" = no variable, every beta 0. Another
 * beta needs a pre-registered test that beat the close, a new bank id and a new migration. */
export type BetaSet = { version: string; coef: Readonly<Record<string, number>> };
const NO_X: Readonly<Record<string, number>> = Object.freeze(Object.fromEntries([]));
export const BETA_V3: BetaSet = Object.freeze({ version: "beta0", coef: NO_X });
export const V3_MAX_SPREAD = 0.05;
export const V3_MIN_MID_SUM = 0.98;
export const V3_MIN_EDGE_NET = 0.03;
export const V3_KELLY_FRACTION = 0.25;
export const V3_MAX_STAKE = 0.02;

const unit = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null);
const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** No-margin fair probability of the picked side from the SAME live book: both sides present,
 * each spread <= 0,05, sum of the two mids >= 0,98; m = picked mid / (picked mid + other mid). */
export function v3MarketFair(b: { ask: unknown; bid: unknown; oppAsk: unknown; oppBid: unknown }): number | null {
  const a = unit(b.ask), bi = unit(b.bid), oa = unit(b.oppAsk), ob = unit(b.oppBid);
  if (a === null || bi === null || oa === null || ob === null || bi > a || ob > oa) return null;
  if (a - bi > V3_MAX_SPREAD + 1e-9 || oa - ob > V3_MAX_SPREAD + 1e-9) return null;
  const mp = (a + bi) / 2, mo = (oa + ob) / 2;
  if (mp + mo < V3_MIN_MID_SUM - 1e-9) return null;
  return mp / (mp + mo);
}

/** p = sigmoid(logit(m) + sum beta_k x_k). A nonzero beta whose x is missing gives null (no bet). */
export function correctedP(m: number, beta: BetaSet = BETA_V3, x: Readonly<Record<string, number>> = NO_X): number | null {
  if (unit(m) === null) return null;
  let z = logit(m);
  for (const [k, b] of Object.entries(beta.coef)) {
    if (b === 0) continue;
    const v = x[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    z += b * v;
  }
  return sigmoid(z);
}

export type V3Decision = { stake: number; p: number; m: number; edgeNet: number; betaVersion: string };
/** controlada-v3 stake on one first-sight paper entry, or null. Mirrors guard_bank_bet (0130). */
export function v3Stake(available: number, e: PaperEntryLite, ctx: BankContext,
  beta: BetaSet = BETA_V3, x: Readonly<Record<string, number>> = NO_X): V3Decision | null {
  const ask = unit(e.entryAsk);
  if (ask === null || entryOdds(ask) < MIN_ODDS - 1e-9 || !(available > 0)) return null;
  if (!freshLiveBook(e, ctx) || ctx.fixtureTaken) return null;
  if ((ctx.maxDrawdown ?? 0) >= STOP_DRAWDOWN - 1e-9) return null;
  const m = v3MarketFair({ ask, bid: e.entryBid, oppAsk: e.oppAsk, oppBid: e.oppBid });
  if (m === null) return null;
  // Same book as the recorded paper fair (the trigger re-checks +-1e-6).
  if (typeof e.marketFair === "number" && Math.abs(e.marketFair - m) > 1e-6) return null;
  const p = correctedP(m, beta, x);
  if (p === null) return null;
  const na = netAsk(ask), edge = p / na - 1;
  if (edge < V3_MIN_EDGE_NET - 1e-9) return null;
  const o = 1 / na;
  const f = Math.min(V3_MAX_STAKE, V3_KELLY_FRACTION * (p * o - 1) / (o - 1));
  if (!(f > 0)) return null;
  const depth = (e.askSize as number) * ask;
  const s = money(Math.min(f * available, CONTROLLED_DAILY_CAP * ctx.balance - ctx.dayStaked, depth, available));
  return s >= CONTROLLED_MIN_STAKE ? { stake: s, p, m, edgeNet: edge, betaVersion: beta.version } : null;
}

// results
export type BankBetLite = { stake: number; outcome: "won" | "lost" | "void" | null; pnl: number | null; recordedAt?: string; settledAt?: string | null };

/** Profit of a settled bet at the entry ask (controlada-v3: net of the taker fee). */
export function bankPnl(outcome: "won" | "lost" | "void", stake: number, entryAsk: number, bank?: BankId): number {
  if (outcome === "void") return 0;
  if (outcome === "lost") return -stake;
  const price = bank === "controlada-v3" ? netAsk(entryAsk) : entryAsk;
  return money(stake * (1 / price - 1));
}

export type BankState = {
  balance: number;       // start + settled P&L
  open: number;          // stakes not settled yet
  available: number;     // balance - open
  bets: number; settled: number; won: number; lost: number;
  staked: number;        // total stake of settled won/lost bets
  roi: number | null;    // settled P&L / settled stake
  peak: number; maxDrawdown: number; drawdown: number;  // settled balance path, in settlement order
  /** Drop from the peak if every open bet lost: (peak - (balance - open)) / peak. */
  worstDrawdown: number;
  broken: boolean;
};

export function bankState(bank: BankId, bets: readonly BankBetLite[]): BankState {
  let balance = BANK_START, open = 0, staked = 0, won = 0, lost = 0, settled = 0, peak = BANK_START, dd = 0;
  // The balance path follows the order results came in (settled_at), like the curve.
  const ordered = [...bets].sort((a, b) =>
    (a.settledAt ?? a.recordedAt ?? "").localeCompare(b.settledAt ?? b.recordedAt ?? "") || (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""));
  for (const b of ordered) {
    if (b.outcome === null) { open += b.stake; continue; }
    settled++;
    if (b.outcome !== "void") { staked += b.stake; b.outcome === "won" ? won++ : lost++; }
    balance = money(balance + (b.pnl ?? 0));
    peak = Math.max(peak, balance);
    dd = Math.max(dd, peak > 0 ? (peak - balance) / peak : 0);
  }
  const available = money(balance - open);
  const minStake = isAggressive(bank) ? AGGRESSIVE_MIN_STAKE : CONTROLLED_MIN_STAKE;
  return {
    balance, open: money(open), available, bets: bets.length, settled, won, lost, staked: money(staked),
    roi: staked > 0 ? (balance - BANK_START) / staked : null, peak, maxDrawdown: dd,
    drawdown: peak > 0 ? (peak - balance) / peak : 0,
    worstDrawdown: peak > 0 ? Math.max(0, (peak - (balance - open)) / peak) : 0,
    broken: open === 0 && balance < minStake,
  };
}

/** Stop rule (bankroll review 2026-11-09): a drop of 20% or more from the peak stops the reading
 * of the bank as evidence and calls the Auditor. Display only for controlada-v2; never applied to the
 * control (agressiva-v2); ENFORCED by the trigger for controlada-v3 (max drawdown, permanent). */
export const STOP_DRAWDOWN = 0.2;
export const stopRuleHit = (s: BankState) => s.drawdown >= STOP_DRAWDOWN - 1e-9;
export const v3Stopped = (s: BankState) => s.maxDrawdown >= STOP_DRAWDOWN - 1e-9;

/** UTC calendar day of a kickoff (the controlled bank's daily cap key). */
export const kickoffDay = (iso: string | null | undefined) => (iso ?? "").slice(0, 10);

/** Percentile bootstrap IC95 of the ROI RATIO sum(pnl) / sum(stake), resampling whole bets (each
 * bet's pnl and stake together; fixed seed). Replaces the unweighted mean of per-bet returns. */
export function bootRatioCi(pnls: readonly number[], stakes: readonly number[], B = 2000, seed = 20261109): { lo: number; hi: number } | null {
  const n = Math.min(pnls.length, stakes.length);
  if (n < 2) return null;
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const out: number[] = [];
  for (let b = 0; b < B; b++) {
    let tp = 0, ts = 0;
    for (let i = 0; i < n; i++) { const j = Math.floor(rnd() * n); tp += pnls[j]!; ts += stakes[j]!; }
    if (ts > 0) out.push(tp / ts);
  }
  if (out.length < 2) return null;
  out.sort((a, b) => a - b);
  return { lo: out[Math.floor(0.025 * out.length)]!, hi: out[Math.ceil(0.975 * out.length) - 1]! };
}

/** CLV of ONE bank's own bets (their paper entries that count as evidence and have a close):
 * gross (ask -> closing mid) and NET of the taker fee, each with its IC95; `gate` = the 150 +
 * IC95 > 0 rule on the NET series (controlada-v3's own counter; the control shows its own cost). */
export type BankClv = { n: number; mean: number | null; lo: number | null; hi: number | null;
  netN: number; netMean: number | null; netLo: number | null; netHi: number | null; gate: EvidenceGate };
export function bankClv(rows: readonly PaperClvRow[]): BankClv {
  const ok = rows.filter((r) => countsAsEvidence(r) && r.clv !== null && r.clv !== undefined);
  const g = ok.map((r) => Number(r.clv)).filter(Number.isFinite);
  const net = ok.map((r) => clvNet(Number(r.entry_ask), Number(r.closing_fair))).filter((x): x is number => x !== null && Number.isFinite(x));
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const gi = bootMeanCi(g), ni = bootMeanCi(net);
  const netGroup = { n: net.length, mean: mean(net), lo: ni?.lo ?? null, hi: ni?.hi ?? null };
  return {
    n: g.length, mean: mean(g), lo: gi?.lo ?? null, hi: gi?.hi ?? null,
    netN: net.length, netMean: netGroup.mean, netLo: netGroup.lo, netHi: netGroup.hi, gate: evidenceGate(netGroup),
  };
}
