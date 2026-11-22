export type FillIntensity = { percentile: number; sampleSize: number };
type ReferenceFill = {
  id: string;
  condition: string;
  side: "BUY" | "SELL";
  outcome: number | null;
  at: number;
  knownAt: number | null;
  usd: number;
  wallet?: string;
};

const MIN_SAMPLE = 20;
const MAX_SAMPLE = 40;
const groupKey = (fill: ReferenceFill) => `${fill.condition}:${fill.side}:${fill.outcome}`;

/** Descriptive midrank against the latest fills already known on this side of the market. */
export function observedFillIntensities(
  fills: Iterable<ReferenceFill>,
  targets: ReadonlySet<string>,
  baseline: "market" | "wallet" | "peers" = "market",
) {
  type KnownFill = ReferenceFill & { knownAt: number };
  const groups = new Map<string, { references: KnownFill[]; selected: KnownFill[] }>();
  for (const fill of fills) {
    if (fill.knownAt == null || fill.outcome == null) continue;
    if (baseline !== "market" && !fill.wallet) continue;
    const group = baseline === "wallet" ? JSON.stringify([fill.wallet, fill.side]) : groupKey(fill);
    let bucket = groups.get(group);
    if (!bucket) groups.set(group, (bucket = { references: [], selected: [] }));
    const known = { ...fill, knownAt: fill.knownAt };
    bucket.references.push(known);
    if (targets.has(fill.id)) bucket.selected.push(known);
  }
  const result = new Map<string, FillIntensity>();
  for (const { references, selected } of groups.values()) {
    if (!selected.length) continue;
    references.sort((a, b) => a.knownAt - b.knownAt || a.at - b.at || a.id.localeCompare(b.id));
    selected.sort((a, b) => a.at - b.at);
    let cursor = 0;
    for (const fill of selected) {
      while (cursor < references.length && references[cursor]!.knownAt < fill.at) cursor++;
      const recent = references.slice(Math.max(0, cursor - MAX_SAMPLE), cursor);
      const sample =
        baseline === "peers" ? recent.filter((prior) => prior.wallet !== fill.wallet) : recent;
      if (sample.length < MIN_SAMPLE) continue;
      const rank = sample.reduce(
        (sum, prior) => sum + (prior.usd < fill.usd ? 1 : prior.usd === fill.usd ? 0.5 : 0),
        0,
      );
      result.set(fill.id, { percentile: (100 * rank) / sample.length, sampleSize: sample.length });
    }
  }
  return result;
}
