/**
 * Reading of a financial cohort (fin-v1 entries or any comparable population), pre-registered 2026-11-14
 * (docs/research/rentabilidade-2026-11-14.md). Fixed stake of 1 unit per entry at the recorded ask; every
 * money number is NET of the Polymarket sports taker fee (`unitPnlNet`, `clvNet`); the close is the R47 one
 * (`closingFromTicks` via `loadMarketCloses`, de-vigged, picked side). Small samples never conclude: below
 * `minN` settled entries the verdict is "amostra_insuficiente". The grid cells are read with a Bonferroni
 * level (`FIN_GRID_LEVEL`); the primary cell with 95 %. Pure; tested in financial-metrics.test.ts.
 */
import { EVIDENCE_MIN_N, clvNet, netAsk, unitPnlNet } from "./value-ledger";
import { wilson } from "./calibration";

export const FIN_GRID_LEVEL = 1 - 0.05 / 8;

export type FinEntryRow = {
  recordedAt: string;
  outcome: string | null;
  /** Recorded best ask of the picked side (entry price). */
  ask: number;
  /** R47 closing fair probability of the picked side; null = no close. */
  closeFair: number | null;
};

export type FinVerdictLabel = "amostra_insuficiente" | "positivo" | "negativo" | "inconclusivo";
export type FinMetrics = {
  entries: number; settled: number; won: number; lost: number; voids: number; pending: number;
  winRate: number | null; winLo: number | null; winHi: number | null;
  units: number; roi: number | null; roiLo: number | null; roiHi: number | null;
  clvN: number; clvMean: number | null; clvLo: number | null; clvHi: number | null; clvBeatShare: number | null;
  meanOdd: number | null; meanFeeShare: number | null;
  maxDrawdown: number; longestLosingStreak: number;
  coverage: number | null;
  verdict: FinVerdictLabel;
};

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Deterministic percentile bootstrap of a mean at any two-sided level (same generator as bootMeanCi). */
export function bootMeanCiLevel(xs: readonly number[], level = 0.95, B = 4000, seed = 20261114): { lo: number; hi: number } | null {
  if (xs.length < 2 || !(level > 0 && level < 1)) return null;
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += xs[Math.floor(rnd() * xs.length)]!;
    means.push(t / xs.length);
  }
  means.sort((a, b) => a - b);
  const a = (1 - level) / 2;
  return { lo: means[Math.max(0, Math.floor(a * B))]!, hi: means[Math.min(B - 1, Math.ceil((1 - a) * B) - 1)]! };
}

export function finCohortMetrics(rows: readonly FinEntryRow[], opts: { minN?: number; level?: number; picks?: number } = {}): FinMetrics {
  const minN = opts.minN ?? EVIDENCE_MIN_N, level = opts.level ?? 0.95;
  const valid = rows.filter((r) => finite(r.ask) && r.ask > 0 && r.ask < 1)
    .slice().sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
  let won = 0, lost = 0, voids = 0, pending = 0, units = 0, peak = 0, maxDd = 0, streak = 0, longest = 0;
  const pnl: number[] = [], clvs: number[] = [], odds: number[] = [], fees: number[] = [];
  for (const r of valid) {
    if (r.outcome === "won" || r.outcome === "lost") {
      const x = unitPnlNet(r.outcome, r.ask);
      pnl.push(x); units += x;
      if (r.outcome === "won") { won++; streak = 0; } else { lost++; streak++; longest = Math.max(longest, streak); }
      peak = Math.max(peak, units); maxDd = Math.max(maxDd, peak - units);
      odds.push(1 / r.ask); fees.push((netAsk(r.ask) - r.ask) / r.ask);
      const c = r.closeFair === null ? null : clvNet(r.ask, r.closeFair);
      if (c !== null && Number.isFinite(c)) clvs.push(c);
    } else if (r.outcome === "void") voids++;
    else pending++;
  }
  const settled = won + lost;
  const w = wilson(won, settled);
  const roiCi = bootMeanCiLevel(pnl, level);
  const clvCi = bootMeanCiLevel(clvs, level);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const roi = mean(pnl), clvMean = mean(clvs);
  let verdict: FinVerdictLabel = "inconclusivo";
  if (settled < minN || clvs.length < minN) verdict = "amostra_insuficiente";
  else if (roiCi && clvCi && roiCi.lo > 0 && clvCi.lo > 0) verdict = "positivo";
  else if (roiCi && roiCi.hi < 0) verdict = "negativo";
  return {
    entries: valid.length, settled, won, lost, voids, pending,
    winRate: settled ? won / settled : null, winLo: w?.lo ?? null, winHi: w?.hi ?? null,
    units: Math.round(units * 1000) / 1000, roi, roiLo: roiCi?.lo ?? null, roiHi: roiCi?.hi ?? null,
    clvN: clvs.length, clvMean, clvLo: clvCi?.lo ?? null, clvHi: clvCi?.hi ?? null,
    clvBeatShare: clvs.length ? clvs.filter((c) => c > 0).length / clvs.length : null,
    meanOdd: mean(odds), meanFeeShare: mean(fees),
    maxDrawdown: Math.round(maxDd * 1000) / 1000, longestLosingStreak: longest,
    coverage: finite(opts.picks) && opts.picks > 0 ? valid.length / opts.picks : null,
    verdict,
  };
}
