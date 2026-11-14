/**
 * Retrospective, DESCRIPTIVE reading of fin-v1 on the official picks already decided (missão de rentabilidade,
 * 2026-11-14). Input: the JSON array of scripts/research/rentabilidade-fin-v1.sql (one row per pick, price of the
 * recording moment, R47 close). The rule is the production code (engine/financial-eligibility.ts) and the money
 * numbers the production helper (engine/financial-metrics.ts): fixed 1-unit stake, net of the taker fee.
 * These picks were already examined before the rule existed, so this is NOT a test: the test is prospective.
 * Usage: bun scripts/research/rentabilidade-fin-v1.ts <rows.json>
 */
import { readFileSync } from "node:fs";
import { FIN_GRID, FIN_PRIMARY, ODD_BAND_LABEL, financialEligibility, oddBand, type FinReason } from "../../src/lib/engine/financial-eligibility";
import { FIN_GRID_LEVEL, finCohortMetrics, type FinEntryRow, type FinMetrics } from "../../src/lib/engine/financial-metrics";

type Row = { id: string; basis: string; policy: string | null; outcome: string; recordedAt: string; scheduledAt: string; odds: number; p: number;
  ask: number; bid: number | null; askSize: number | null; otherAsk: number | null; otherBid: number | null; hasReferenceQuote: boolean;
  closePick: number | null };

const rows: Row[] = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
const verdictOf = (r: Row) => financialEligibility({
  basis: r.basis, probability: r.p,
  side: { ask: r.ask, bid: r.bid, askSize: r.askSize },
  other: r.otherAsk !== null && r.otherBid !== null ? { ask: r.otherAsk, bid: r.otherBid } : null,
  // Only rows with a frozen referenceQuote passed `verifiedPolymarketMarket`; the start is the recorded fixture time.
  marketVerified: r.hasReferenceQuote, marketStart: r.scheduledAt, fixtureStart: r.scheduledAt,
});
const entry = (r: Row): FinEntryRow => ({ recordedAt: r.recordedAt, outcome: r.outcome, ask: r.ask, closeFair: r.closePick });
const f = (x: number | null, d = 1) => (x === null ? "—" : (x * 100).toFixed(d) + "%");
const line = (label: string, m: FinMetrics) =>
  `${label.padEnd(34)} n=${String(m.settled).padStart(3)} W=${String(m.won).padStart(3)} WR=${f(m.winRate)} [${f(m.winLo)}; ${f(m.winHi)}]` +
  ` ROI líq=${f(m.roi)} [${f(m.roiLo)}; ${f(m.roiHi)}] u=${m.units.toFixed(2)} CLV líq=${f(m.clvMean)} (n=${m.clvN}) [${f(m.clvLo)}; ${f(m.clvHi)}]` +
  ` odd=${m.meanOdd?.toFixed(3) ?? "—"} taxa=${f(m.meanFeeShare, 2)} DD=${m.maxDrawdown.toFixed(2)}u seq=${m.longestLosingStreak} → ${m.verdict}`;

const judged = rows.map((r) => ({ r, v: verdictOf(r) }));
const all = judged.map((x) => entry(x.r));
console.log(`População: ${rows.length} palpites oficiais decididos com odd e probabilidade (P5 + inclinações).`);
console.log(line("ANTES: todos os palpites", finCohortMetrics(all, { picks: rows.length })));
console.log(line(`DEPOIS: entradas fin-v1 (${FIN_PRIMARY.id})`, finCohortMetrics(judged.filter((x) => x.v.eligible).map((x) => entry(x.r)), { picks: rows.length })));
const evaluable = judged.filter((x) => x.r.hasReferenceQuote && x.r.otherAsk !== null);
console.log(`Avaliáveis (cotação gravada + outro lado no registro): ${evaluable.length}`);
console.log(line("  avaliáveis: todos", finCohortMetrics(evaluable.map((x) => entry(x.r)), { picks: evaluable.length })));
console.log(line("  avaliáveis: entradas fin-v1", finCohortMetrics(evaluable.filter((x) => x.v.eligible).map((x) => entry(x.r)), { picks: evaluable.length })));
console.log("\nGrade pré-registrada (nível Bonferroni " + FIN_GRID_LEVEL.toFixed(5) + "):");
for (const c of FIN_GRID) console.log(line("  " + c.id, finCohortMetrics(judged.filter((x) => x.v.grid[c.id]).map((x) => entry(x.r)), { picks: rows.length, level: FIN_GRID_LEVEL })));
console.log("\nFaixas de odd (todos os palpites):");
for (const b of Object.keys(ODD_BAND_LABEL) as (keyof typeof ODD_BAND_LABEL)[])
  console.log(line("  " + ODD_BAND_LABEL[b], finCohortMetrics(judged.filter((x) => oddBand(x.v.odd) === b).map((x) => entry(x.r)), { minN: 150 })));
console.log("\nFaixas de odd (entradas fin-v1):");
for (const b of Object.keys(ODD_BAND_LABEL) as (keyof typeof ODD_BAND_LABEL)[]) {
  const xs = judged.filter((x) => x.v.eligible && oddBand(x.v.odd) === b);
  if (xs.length) console.log(line("  " + ODD_BAND_LABEL[b], finCohortMetrics(xs.map((x) => entry(x.r)))));
}
const reasons = new Map<FinReason, number>(), firsts = new Map<FinReason, number>();
for (const { v } of judged) { for (const r of v.reasons) reasons.set(r, (reasons.get(r) ?? 0) + 1); if (v.reasons[0]) firsts.set(v.reasons[0], (firsts.get(v.reasons[0]) ?? 0) + 1); }
console.log("\nMotivos (qualquer / primeiro):", [...reasons].map(([k, n]) => `${k} ${n}/${firsts.get(k) ?? 0}`).join(", "));
console.log("Entradas:", judged.filter((x) => x.v.eligible).map((x) => `${x.r.recordedAt.slice(0, 16)} ${x.r.basis} p=${x.r.p.toFixed(3)} odd=${x.v.odd} EVlíq=${f(x.v.evNet)} ${x.r.outcome}`).join(" | "));
