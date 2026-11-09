import { countsAsEvidence, evidenceGate, paperClvSummary, policyOf, unitPnlNet, type EvidenceGate, type PaperClvRow } from "@/lib/engine/value-ledger";

/** Paper-ledger block of the members' "bot vs mercado" banner (pure, so the gate choice is tested).
 * Gestor de Banca review (2026-11-09, D1): the series that DECIDES is the one NET of the Polymarket
 * taker fee (`gate` = gate of `net`, same as `bankroll.functions.ts` and BankrollsPanel); the gross
 * series keeps its own `grossGate`, shown labelled "não decide". */
export type MarketRealityPaper = { n: number; withClv: number; meanClv: number | null; wouldBet: number; betsWithClv: number; betsMeanClv: number | null;
  betsClvLo: number | null; betsClvHi: number | null;
  /** The evidence rule: 150+ entries of the NET rule with a close and net-CLV IC95 entirely above 0. */
  gate: EvidenceGate;
  /** Same 150 + IC95 rule on the gross `would_bet` series: shown, never decides. */
  grossGate: EvidenceGate;
  settledUnits: number | null;
  /** Gross series, net of the Polymarket taker fee (display). */
  betsNetMeanClv: number | null; settledUnitsNet: number | null;
  /** Comparison series `late_window` (T-90..T-30 min): never counted toward the 150. */
  late: { n: number; wouldBet: number; betsWithClv: number; betsMeanClv: number | null; betsNetMeanClv: number | null };
  /** NET rule (`wouldBetNet`), official series: marked entries, net counter toward 150 (with close), net CLV and its gate (= `gate`). */
  net: { entries: number; n: number; meanClv: number | null; lo: number | null; hi: number | null; gate: EvidenceGate } };

type Row = PaperClvRow & { would_bet: boolean | null; outcome: string | null; unit_pnl?: unknown; entry_ask?: unknown };

export function marketRealityPaper(rows: readonly Row[]): MarketRealityPaper {
  const sum = paperClvSummary(rows);
  // Official series only (first sight): the late-window entries are a comparison series.
  const settledBets = rows.filter((r) => policyOf(r) === "first_sight" && countsAsEvidence(r) && r.would_bet && (r.outcome === "won" || r.outcome === "lost"));
  const netGate = evidenceGate(sum.net);
  return {
    n: sum.entries,
    withClv: sum.all.n,
    meanClv: sum.all.mean,
    wouldBet: sum.betEntries,
    betsWithClv: sum.bets.n,
    betsMeanClv: sum.bets.mean,
    betsClvLo: sum.bets.lo,
    betsClvHi: sum.bets.hi,
    gate: netGate,
    grossGate: evidenceGate(sum.bets),
    settledUnits: settledBets.length ? settledBets.reduce((s, r) => s + Number(r.unit_pnl ?? 0), 0) : null,
    betsNetMeanClv: sum.bets.netMean ?? null,
    settledUnitsNet: settledBets.length ? settledBets.reduce((s, r) => s + unitPnlNet(r.outcome as "won" | "lost", Number(r.entry_ask)), 0) : null,
    late: { n: sum.late.entries, wouldBet: sum.late.betEntries, betsWithClv: sum.late.bets.n, betsMeanClv: sum.late.bets.mean,
      betsNetMeanClv: sum.late.bets.netMean ?? null },
    net: { entries: sum.net.entries, n: sum.net.n, meanClv: sum.net.mean, lo: sum.net.lo, hi: sum.net.hi, gate: netGate },
  };
}
