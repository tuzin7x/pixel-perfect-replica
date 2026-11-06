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

/** CLV of a pick at the market price when it was recorded: the ask of the
 * chosen side at (or right after) recording vs the last pre-kickoff ask.
 * Works for every pick with a quoted market, not only those that stored a
 * reference odd. Ticks must be sorted by time; null when not measurable. */
export function pickClvFromTicks(ticks: readonly { at: number; ask: number | null }[], recordedAt: number, kickoff: number): number | null {
  const pre = ticks.filter((t) => t.at < kickoff && t.ask != null && t.ask > 0 && t.ask < 1);
  if (pre.length < 2) return null;
  const open = pre.find((t) => t.at >= recordedAt) ?? null;
  const before = [...pre].reverse().find((t) => t.at < recordedAt) ?? null;
  const o = open ?? before;
  const c = pre[pre.length - 1]!;
  if (!o || o === c || c.at - o.at < 10 * 60_000) return null;
  return clv(1 / o.ask!, c.ask!);
}
