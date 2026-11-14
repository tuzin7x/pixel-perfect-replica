/**
 * 7x Bot V6 — "tier + fast update" challenger (research / shadow only, never
 * promoted by code).
 *
 * What V1–V5 never tried, and why each piece exists:
 *  1. Tier prior. Every new team used to start at 1500, so a debutant in an
 *     S-tier event and a team from an open qualifier looked identical. V6
 *     seeds a team's FIRST rating from the PandaScore tier of the event where
 *     it first appears (pre-game listing data, never a result).
 *  2. Provisional K. New teams converge faster (K * (1 + boost/sqrt(1+n))).
 *  3. Fast availability. A 24h embargo throws away yesterday's result in the
 *     middle of a tournament. V6 lets a result count once a conservative
 *     series duration has passed (BO1 2h, BO3 5h, BO5 8h) AND, in backtests,
 *     an extra forecast lead (default 6h) — mirroring the prospective shadow,
 *     which records V6 at most 6h before kickoff from results already in the DB.
 *  4. Map-level updates. A 2-0 moves ratings more than a 2-1; one map
 *     strength serves BO1/BO3/BO5 via `seriesFromMap` (no per-format model).
 *
 * Odds, market prices, rankings and rosters never enter: the input type has no
 * field for them and extra fields are ignored.
 */
import { prepareMatches, seriesFromMap, type Exclusion, type V4Format, type V4Match, type V4Raw, type V4Row } from "./ai-v4-lab";

export const V6_VERSION = "v6-tier-fast-2026-11-04";
const H = 3600_000, DAY = 24 * H;

/** Conservative wall-clock length of a series, from the planned start. */
export const V6_SERIES_DURATION_MS: Record<V4Format, number> = { BO1: 2 * H, BO3: 5 * H, BO5: 8 * H };
export const V6_EMBARGO_24H_MS = 24 * H;

export type V6Raw = V4Raw & {
  tier?: string | null;
  /** PostgREST embed shape: `tournament:tournaments(tier)`. */
  tournament?: { tier?: string | null } | null;
};
export type V6Match = V4Match & { tier: number | null };

const TIERS: Record<string, number> = { s: 2, a: 1, b: 0, c: -1, d: -2 };
/** PandaScore tier letter → steps around B. Unknown / "unranked" → null (no prior shift). */
export function tierIndex(t: string | null | undefined): number | null {
  if (typeof t !== "string") return null;
  const v = TIERS[t.trim().toLowerCase()];
  return v === undefined ? null : v;
}

export function prepareV6(raw: readonly V6Raw[]): { matches: V6Match[]; excluded: Record<Exclusion, number> } {
  const tier = new Map<string, number | null>();
  for (const r of raw) if (!tier.has(r.id)) tier.set(r.id, tierIndex(r.tier ?? r.tournament?.tier ?? null));
  const { matches, excluded } = prepareMatches(raw);
  return { matches: matches.map(m => ({ ...m, tier: tier.get(m.id) ?? null })), excluded };
}

export type V6Params = {
  /** K per map (map-unit Elo). */
  kMap: number;
  /** Rating points per tier step for a team's first rating (0 = everyone starts at 1500). */
  tierStep: number;
  /** Provisional K multiplier: K * (1 + boost / sqrt(1 + seriesPlayed)). */
  provisionalBoost: number;
  /** When a finished result may influence later forecasts. */
  availability: "embargo24h" | "duration";
  /** Backtest only: forecast is assumed to be made this long before kickoff. */
  leadMs: number;
};
/** Pre-declared BEFORE looking at any V6 result; this is what the prospective shadow records. */
export const V6_SHADOW_PARAMS: V6Params = { kMap: 16, tierStep: 50, provisionalBoost: 1.5, availability: "duration", leadMs: 6 * H };
/** Same walk with every V6 idea switched off: map-unit Elo, 24h embargo, no lead. */
export const V6_OFF: V6Params = { kMap: 16, tierStep: 0, provisionalBoost: 0, availability: "embargo24h", leadMs: 0 };

/** Small grid for the study; selection on validation log loss only. Lead is fixed (honest prospective timing). */
export const V6_GRID: V6Params[] = [10, 16, 24].flatMap(kMap => [0, 50, 100].flatMap(tierStep =>
  [0, 1.5].flatMap(provisionalBoost => (["embargo24h", "duration"] as const).map(availability =>
    ({ kMap, tierStep, provisionalBoost, availability, leadMs: availability === "duration" ? 6 * H : 0 })))));

export function v6AvailableAt(m: Pick<V4Match, "at" | "format">, availability: V6Params["availability"]): number {
  return m.at + (availability === "embargo24h" ? V6_EMBARGO_24H_MS : V6_SERIES_DURATION_MS[m.format]);
}

export type V6Row = V4Row & { priorA: number; priorB: number };
type Team = { r: number; prior: number; n: number };
const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
const expect1 = (ra: number, rb: number) => 1 / (1 + 10 ** ((rb - ra) / 400));

export type V6WalkOptions = {
  /** Fixtures predicted but whose (placeholder) result is never applied. */
  forecastOnly?: ReadonlySet<string>;
  /** Forecast time for every fixture (prospective recording time). Overrides `at - leadMs`. */
  asOf?: number;
  /** Audit A7 (2026-11-13): insert a new result only among the NOT yet applied ones. The original
   * walk searched the whole queue, so a short series (BO1, 2 h) finishing before an already applied
   * long one (BO5, 8 h) landed before `head`, shifted the queue and made the long result apply twice.
   * Off by default: the recorded V6 shadow and the consensus keep their pre-registered behaviour;
   * `SHADOW_V6_Q2` records the corrected walk as a new shadow. */
  queueFix?: boolean;
  /** Performance mission (2026-11-14): a team's prior is the tier of its FIRST EVENT in time (the V6
   * definition). The prospective queue walk (`queueFix` + `asOf`) applied every result before any
   * forecast in AVAILABILITY order, so a team first met in a later short series (BO1, ready after 2 h)
   * than its first long one (BO5, 8 h) took the later event's tier. `SHADOW_V6_Q3` records the fix. */
  priorFix?: boolean;
};

/**
 * Walk-forward. Each fixture is forecast at `asOf ?? at - leadMs` from results
 * whose availability time is <= that instant; its own result is queued after.
 * Input must be sorted by (at, id) — `prepareV6` does that.
 */
export function walkV6(ms: readonly V6Match[], p: V6Params, opts: V6WalkOptions = {}): V6Row[] {
  const teams = new Map<string, Team>();
  const get = (id: string, tier: number | null) => {
    let t = teams.get(id);
    if (!t) {
      const prior = 1500 + p.tierStep * (tier ?? 0);
      t = { r: prior, prior, n: 0 };
      teams.set(id, t);
    }
    return t;
  };
  // Pending results ordered by availability time (formats have different durations).
  const pending: { ready: number; m: V6Match }[] = [];
  const enqueue = (m: V6Match) => {
    const ready = v6AvailableAt(m, p.availability);
    let lo = opts.queueFix ? head : 0, hi = pending.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pending[mid]!.ready <= ready) lo = mid + 1; else hi = mid; }
    pending.splice(lo, 0, { ready, m });
  };
  let head = 0;
  const apply = (m: V6Match) => {
    const a = get(m.a, m.tier), b = get(m.b, m.tier);
    const e = expect1(a.r, b.r);
    const surprise = m.sa - (m.sa + m.sb) * e;
    const ka = p.kMap * (1 + p.provisionalBoost / Math.sqrt(1 + a.n));
    const kb = p.kMap * (1 + p.provisionalBoost / Math.sqrt(1 + b.n));
    a.r += ka * surprise; b.r -= kb * surprise;
    a.n++; b.n++;
  };
  const out: V6Row[] = [];
  if (opts.queueFix && opts.asOf !== undefined) {
    // Prospective walk (one recording instant): every result available at asOf is applied ONCE, in
    // availability order, before any forecast; forecasts read that single state.
    if (opts.priorFix) for (const m of ms) { get(m.a, m.tier); get(m.b, m.tier); } // priors by first event in time
    for (const m of ms) if (!opts.forecastOnly?.has(m.id)) enqueue(m);
    while (head < pending.length && pending[head]!.ready <= opts.asOf) apply(pending[head++]!.m);
    for (const m of ms) {
      const a = get(m.a, m.tier), b = get(m.b, m.tier);
      const q = clamp(seriesFromMap(expect1(a.r, b.r), m.format));
      out.push({ id: m.id, at: m.at, format: m.format, p: q, y: m.sa > m.sb ? 1 : 0, nA: a.n, nB: b.n, priorA: a.prior, priorB: b.prior });
    }
    return out;
  }
  for (const m of ms) {
    const t = opts.asOf ?? m.at - p.leadMs;
    while (head < pending.length && pending[head]!.ready <= t) apply(pending[head++]!.m);
    const a = get(m.a, m.tier), b = get(m.b, m.tier);
    const q = clamp(seriesFromMap(expect1(a.r, b.r), m.format));
    out.push({ id: m.id, at: m.at, format: m.format, p: q, y: m.sa > m.sb ? 1 : 0, nA: a.n, nB: b.n, priorA: a.prior, priorB: b.prior });
    if (!opts.forecastOnly?.has(m.id)) enqueue(m);
  }
  return out;
}

/** Selective-pick table: accuracy and coverage when only forecasting at >= threshold. */
export function selectiveTable(rows: readonly V4Row[], thresholds: readonly number[] = [0.55, 0.58, 0.6, 0.65, 0.7]) {
  return thresholds.map(t => {
    const picked = rows.filter(r => Math.max(r.p, 1 - r.p) >= t);
    const correct = picked.filter(r => (r.p > 0.5) === (r.y === 1)).length;
    return { threshold: t, picks: picked.length, correct, accuracy: picked.length ? correct / picked.length : null,
      coverage: rows.length ? picked.length / rows.length : null };
  });
}
