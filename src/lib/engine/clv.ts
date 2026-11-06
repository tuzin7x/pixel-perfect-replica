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

/** A tick's fair price for one side: the book midpoint, only when the book
 * is real (bid <= ask, spread <= MAX_SPREAD). An empty book (e.g. ask 0,95 /
 * bid 0,05 overnight) is not a price and is ignored. */
export const MAX_SPREAD = 0.1;
export type SideTick = { at: number; bid: number | null; ask: number | null };
export function fairPrice(t: SideTick): number | null {
  const { bid, ask } = t;
  if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || bid > ask || ask - bid > MAX_SPREAD) return null;
  return (bid + ask) / 2;
}

/** CLV of a pick at the market's fair price: first real price at (or the last
 * before) recording vs the last real price before kickoff. Both ends must be
 * real books and at least 10 minutes apart; null when not measurable. */
export function pickClvFromTicks(ticks: readonly SideTick[], recordedAt: number, kickoff: number): number | null {
  const pre = ticks.filter((t) => t.at < kickoff).map((t) => ({ at: t.at, p: fairPrice(t) })).filter((t): t is { at: number; p: number } => t.p != null);
  if (pre.length < 2) return null;
  const open = pre.find((t) => t.at >= recordedAt) ?? [...pre].reverse().find((t) => t.at < recordedAt) ?? null;
  const close = pre[pre.length - 1]!;
  if (!open || open === close || close.at - open.at < 10 * 60_000) return null;
  return close.p / open.p - 1;
}
