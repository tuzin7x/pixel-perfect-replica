/**
 * Closing-line value (pure). A pick recorded at decimal odd `o` whose side's
 * last pre-kickoff ask is `a` (implied probability) beat the close by
 * CLV = o × a − 1 (equivalently o / closingDecimal − 1). Positive average CLV
 * is the earliest reliable signal of a real edge; odds never feed the model.
 */
export function clv(recordedOdd: number, closingAsk: number): number | null {
  if (!(recordedOdd > 1) || !(closingAsk > 0 && closingAsk < 1)) return null;
  return recordedOdd * closingAsk - 1;
}

export type ClvSummary = { n: number; avg: number | null; beat: number; beatShare: number | null };

export function summarizeClv(values: readonly (number | null)[]): ClvSummary {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  const beat = v.filter((x) => x > 0).length;
  return { n: v.length, avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, beat, beatShare: v.length ? beat / v.length : null };
}
