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
 *    stakes in play never exceed AGGRESSIVE_MAX_EXPOSURE of the balance;
 *  - "controlada-v2": only entries the paper ledger marks `would_bet` (edge
 *    >= 3%, tight book, agreement with the market); 1/4 Kelly (<= 2%) of the
 *    available balance; at most CONTROLLED_DAILY_CAP of the balance staked on
 *    fixtures kicking off the same UTC day.
 */
export const BANK_START = 50;
export const MIN_ODDS = 1.5;
export type BankId = "agressiva-v1" | "controlada-v1" | "agressiva-v2" | "controlada-v2";
export type BankDef = { id: BankId; label: string; rule: string; active: boolean };
export const BANKS: BankDef[] = [
  { id: "agressiva-v2", label: "Banca Agressiva", active: true,
    rule: "Mínimo US$ 10 ou 20% do saldo; todo palpite com odd ≥ 1,50; no máximo 50% do saldo em jogo; só preço ao vivo com liquidez." },
  { id: "controlada-v2", label: "Banca Controlada", active: true,
    rule: "1/4 de Kelly (máx. 2%) só com valor ≥ 3% e mercado de acordo; teto de 6% do saldo por dia; odd ≥ 1,50; só preço ao vivo com liquidez." },
  { id: "agressiva-v1", label: "Agressiva v1", active: false, rule: "Regras antigas (até 09/11): aceitava preço antigo e 100% do saldo em jogo." },
  { id: "controlada-v1", label: "Controlada v1", active: false, rule: "Regras antigas (até 09/11): apostava com qualquer valor positivo." },
];
export const ACTIVE_BANKS = BANKS.filter((b) => b.active);
export const AGGRESSIVE_MIN_STAKE = 10;
export const AGGRESSIVE_FRACTION = 0.2;
export const AGGRESSIVE_MAX_EXPOSURE = 0.5;
export const CONTROLLED_MIN_STAKE = 0.5;
export const CONTROLLED_DAILY_CAP = 0.06;
export const MAX_ENTRY_AGE_MS = 30 * 60_000;

const money = (x: number) => Math.floor(x * 100) / 100;
const isAggressive = (b: BankId) => b.startsWith("agressiva");

export type PaperEntryLite = {
  entryAsk: number; kellyStake: number; edge: number; askSize?: number | null;
  /** v2 only: entry provenance and freshness, and the paper ledger's own bet verdict. */
  source?: string | null; observedAt?: string | null; wouldBet?: boolean | null;
};
/** v2 only: the bank's current settled balance, stakes in play, and stakes already on this kickoff day. */
export type BankContext = { now: number; balance: number; open: number; dayStaked: number };

/** Decimal odds of an entry at the executable ask. */
export const entryOdds = (ask: number) => 1 / ask;

/** Stake for one bank on one paper entry, or null when it does not bet. */
export function bankStake(bank: BankId, available: number, e: PaperEntryLite, ctx?: BankContext): number | null {
  if (!(e.entryAsk > 0 && e.entryAsk < 1) || entryOdds(e.entryAsk) < MIN_ODDS - 1e-9) return null;
  if (!(available > 0)) return null;
  const v2 = bank.endsWith("-v2");
  if (v2) {
    if (!ctx) return null;
    if (e.source !== "live_book" || !(typeof e.askSize === "number" && Number.isFinite(e.askSize))) return null;
    const age = ctx.now - Date.parse(e.observedAt ?? "");
    if (!(age >= -60_000 && age <= MAX_ENTRY_AGE_MS)) return null;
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
  if (v2 && e.wouldBet !== true) return null;
  let cap = depth;
  if (v2) cap = Math.min(cap, CONTROLLED_DAILY_CAP * ctx!.balance - ctx!.dayStaked);
  const s = money(Math.min(cap, e.kellyStake * available));
  return s >= CONTROLLED_MIN_STAKE ? s : null;
}

export type BankBetLite = { stake: number; outcome: "won" | "lost" | "void" | null; pnl: number | null; recordedAt?: string; settledAt?: string | null };

/** Profit of a settled bet at the entry ask. */
export function bankPnl(outcome: "won" | "lost" | "void", stake: number, entryAsk: number): number {
  if (outcome === "void") return 0;
  return outcome === "won" ? money(stake * (1 / entryAsk - 1)) : -stake;
}

export type BankState = {
  balance: number;       // start + settled P&L
  open: number;          // stakes not settled yet
  available: number;     // balance - open
  bets: number; settled: number; won: number; lost: number;
  staked: number;        // total stake of settled won/lost bets
  roi: number | null;    // settled P&L / settled stake
  peak: number; maxDrawdown: number; drawdown: number;  // settled balance path, in settlement order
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
  return { balance, open: money(open), available, bets: bets.length, settled, won, lost, staked: money(staked),
    roi: staked > 0 ? (balance - BANK_START) / staked : null, peak, maxDrawdown: dd,
    drawdown: peak > 0 ? (peak - balance) / peak : 0, broken: open === 0 && balance < minStake };
}

/** Stop rule (bankroll review 2026-11-09): a drop of 20% or more from the peak stops the reading
 * of the bank as evidence and calls the Auditor. Display only; the bank rules do not change. */
export const STOP_DRAWDOWN = 0.2;
export const stopRuleHit = (s: BankState) => s.drawdown >= STOP_DRAWDOWN - 1e-9;

/** UTC calendar day of a kickoff (the controlled bank's daily cap key). */
export const kickoffDay = (iso: string | null | undefined) => (iso ?? "").slice(0, 10);
