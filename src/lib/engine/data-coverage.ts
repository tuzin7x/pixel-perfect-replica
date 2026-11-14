/**
 * Coverage of the free data per period and tier, and its drift (re-audit item 19, 2026-11-14).
 *
 * Input: the coverage matrix frozen with each analysed fixture (`pregame_analyses.coverage`, written
 * before kickoff by the recorder: maps, roster, players, ranking, model, h2h, form, rest, LAN, SoS,
 * format), joined with the fixture's tier. Output: the share of fixtures with each factor available /
 * partial / missing, per period (n-day buckets counted back from `now`) and tier, plus drift flags
 * (a factor whose availability fell by >= `drop` in the latest period against the earlier ones, with
 * enough fixtures on both sides). Counts only: never a chance to win, never a model input (R29).
 * Pure; read by the admin only (R11).
 */
export const COVERAGE_FACTORS = ["maps", "roster", "players", "ranking", "model", "h2h", "form", "rest", "lan", "sos", "format"] as const;
export type CoverageStatus = "available" | "partial" | "missing";
export type CoverageInputRow = { scheduled_at: string; tier: string | null; factors: readonly { id: string; status: string }[] | null | undefined };
export type CoverageCell = {
  period: string; tier: string; n: number;
  /** Share of the cell's fixtures per factor and status (0..1); factors absent from a matrix count as missing. */
  share: Record<string, Record<CoverageStatus, number>>;
};
export type CoverageDrift = { tier: string; factor: string; before: number; after: number; nBefore: number; nAfter: number };

const TIERS = new Set(["s", "a", "b", "c"]);
export const tierLabel = (t: string | null | undefined) => (t && TIERS.has(t.toLowerCase()) ? t.toUpperCase() : "outros");
const DAY = 86400_000;

/** Fixtures grouped by n-day period (the latest ends at `now`) and tier ("todos" = every tier). */
export function coverageTable(rows: readonly CoverageInputRow[], opts: { now: number; periodDays?: number; periods?: number }): CoverageCell[] {
  const len = (opts.periodDays ?? 7) * DAY, periods = opts.periods ?? 4;
  const cells = new Map<string, { period: string; tier: string; n: number; counts: Record<string, Record<CoverageStatus, number>> }>();
  for (const r of rows) {
    const at = Date.parse(r.scheduled_at);
    if (!Number.isFinite(at) || at > opts.now) continue;
    const k = Math.floor((opts.now - at) / len);
    if (k >= periods) continue;
    const period = new Date(opts.now - (k + 1) * len).toISOString().slice(0, 10);
    const status = new Map((r.factors ?? []).map((f) => [f.id, f.status]));
    for (const tier of [tierLabel(r.tier), "todos"]) {
      const key = period + "|" + tier;
      const c = cells.get(key) ?? { period, tier, n: 0, counts: {} };
      c.n++;
      for (const f of COVERAGE_FACTORS) {
        const s = status.get(f);
        const st: CoverageStatus = s === "available" || s === "partial" ? s : "missing";
        const fc = (c.counts[f] ??= { available: 0, partial: 0, missing: 0 });
        fc[st]++;
      }
      cells.set(key, c);
    }
  }
  return [...cells.values()].sort((a, b) => b.period.localeCompare(a.period) || a.tier.localeCompare(b.tier)).map((c) => ({
    period: c.period, tier: c.tier, n: c.n,
    share: Object.fromEntries(Object.entries(c.counts).map(([f, x]) => [f, { available: x.available / c.n, partial: x.partial / c.n, missing: x.missing / c.n }])),
  }));
}

/** Factors whose availability fell by >= `drop` in the latest period against the earlier ones (n >= minN each side). */
export function coverageDrift(cells: readonly CoverageCell[], opts: { drop?: number; minN?: number } = {}): CoverageDrift[] {
  const drop = opts.drop ?? 0.2, minN = opts.minN ?? 20;
  const latest = cells.reduce((m, c) => (c.period > m ? c.period : m), "");
  const out: CoverageDrift[] = [];
  for (const tier of [...new Set(cells.map((c) => c.tier))]) {
    const now = cells.find((c) => c.tier === tier && c.period === latest);
    const before = cells.filter((c) => c.tier === tier && c.period !== latest);
    const nBefore = before.reduce((s, c) => s + c.n, 0);
    if (!now || now.n < minN || nBefore < minN) continue;
    for (const f of COVERAGE_FACTORS) {
      const b = before.reduce((s, c) => s + (c.share[f]?.available ?? 0) * c.n, 0) / nBefore;
      const a = now.share[f]?.available ?? 0;
      if (b - a >= drop) out.push({ tier, factor: f, before: b, after: a, nBefore, nAfter: now.n });
    }
  }
  return out.sort((x, y) => (y.before - y.after) - (x.before - x.after));
}
