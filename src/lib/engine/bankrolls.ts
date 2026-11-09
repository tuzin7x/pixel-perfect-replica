/**
 * Two fictitious bankrolls (owner decision 2026-11-09), pure rules.
 *
 * Both start at US$ 50 and bet only on official recorded picks whose paper
 * entry (`value_bets_paper`: executable Polymarket ask frozen before kickoff)
 * pays decimal odds >= MIN_ODDS. Nothing is wagered for real.
 *  - "agressiva-v1": every eligible pick; stake = max(US$ 10, 20% of the
 *    available balance), never above it. Below US$ 10 available it cannot bet;
 *    with nothing open and < US$ 10 it is broken (no refill).
 *  - "controlada-v1": only picks with value at the ask; stake = the paper
 *    entry's 1/4 Kelly fraction (capped at 2%) of the available balance.
 * Available = 50 + settled P&L - stakes still open. A rule change is a new
 * bank id, never an edit of the old one.
 */
export const BANK_START = 50;
export const MIN_ODDS = 1.5;
export type BankId = "agressiva-v1" | "controlada-v1";
export const BANKS: { id: BankId; label: string; rule: string }[] = [
  { id: "agressiva-v1", label: "Banca Agressiva", rule: "Mínimo US$ 10 ou 20% do saldo disponível; todo palpite com odd ≥ 1,50." },
  { id: "controlada-v1", label: "Banca Controlada", rule: "1/4 de Kelly (máx. 2% do saldo) só quando há valor no preço; odd ≥ 1,50." },
];
export const AGGRESSIVE_MIN_STAKE = 10;
export const AGGRESSIVE_FRACTION = 0.2;
export const CONTROLLED_MIN_STAKE = 0.5;

const money = (x: number) => Math.floor(x * 100) / 100;

export type PaperEntryLite = { entryAsk: number; kellyStake: number; edge: number; askSize?: number | null };

/** Decimal odds of an entry at the executable ask. */
export const entryOdds = (ask: number) => 1 / ask;

/** Stake for one bank on one paper entry, or null when it does not bet. */
export function bankStake(bank: BankId, available: number, e: PaperEntryLite): number | null {
  if (!(e.entryAsk > 0 && e.entryAsk < 1) || entryOdds(e.entryAsk) < MIN_ODDS - 1e-9) return null;
  if (!(available > 0)) return null;
  const depth = typeof e.askSize === "number" && Number.isFinite(e.askSize) ? e.askSize * e.entryAsk : Infinity;
  if (bank === "agressiva-v1") {
    if (available < AGGRESSIVE_MIN_STAKE) return null;
    const s = money(Math.min(available, depth, Math.max(AGGRESSIVE_MIN_STAKE, AGGRESSIVE_FRACTION * available)));
    return s >= AGGRESSIVE_MIN_STAKE ? s : null;
  }
  if (!(e.edge > 0) || !(e.kellyStake > 0)) return null;
  const s = money(Math.min(depth, e.kellyStake * available));
  return s >= CONTROLLED_MIN_STAKE ? s : null;
}

export type BankBetLite = { stake: number; outcome: "won" | "lost" | "void" | null; pnl: number | null; recordedAt?: string };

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
  peak: number; maxDrawdown: number;  // on the settled balance path
  broken: boolean;
};

export function bankState(bank: BankId, bets: readonly BankBetLite[]): BankState {
  let balance = BANK_START, open = 0, staked = 0, won = 0, lost = 0, settled = 0, peak = BANK_START, dd = 0;
  const ordered = [...bets].sort((a, b) => (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""));
  for (const b of ordered) {
    if (b.outcome === null) { open += b.stake; continue; }
    settled++;
    if (b.outcome !== "void") { staked += b.stake; b.outcome === "won" ? won++ : lost++; }
    balance = money(balance + (b.pnl ?? 0));
    peak = Math.max(peak, balance);
    dd = Math.max(dd, peak > 0 ? (peak - balance) / peak : 0);
  }
  const available = money(balance - open);
  const minStake = bank === "agressiva-v1" ? AGGRESSIVE_MIN_STAKE : CONTROLLED_MIN_STAKE;
  return { balance, open: money(open), available, bets: bets.length, settled, won, lost, staked: money(staked),
    roi: staked > 0 ? (balance - BANK_START) / staked : null, peak, maxDrawdown: dd,
    broken: open === 0 && balance < minStake };
}
