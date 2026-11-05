/**
 * "Alta confiança" — two independent rating models must agree.
 *
 * The production Elo (elo-series-v1, K=24, recorded in `predictions`) picks a
 * side with >= CONSENSUS_ELO_MIN, AND the V6 tier-aware Elo (different
 * update rule and event-tier priors), computed from results available with a
 * 24h embargo at forecast time, gives that SAME side >= CONSENSUS_V6_MIN.
 * The existing sample gates and the fresh-rank contradiction block still apply.
 *
 * Chosen by scripts/research/high-confidence-study.ts on 9.925 finished series
 * (chronological 60/20/20; rule picked on validation, test read once):
 *   exploration 69,5% (n=732) · validation 70,9% (n=358) · test 73,9% (n=482, ~12/day).
 * The test window overlaps the period used to design V6, so it is a
 * retrospective audit, not a prospective proof. Odds never enter. Pure.
 */
import { prepareV6, walkV6, tierIndex, V6_SHADOW_PARAMS, type V6Match, type V6Params, type V6Raw } from "./v6-lab";
import type { V4Format } from "./ai-v4-lab";

export const CONSENSUS_VERSION = "consensus-elo-v6-2026-11-05";
export const CONSENSUS_ELO_MIN = 0.6;
export const CONSENSUS_V6_MIN = 0.65;
export const CONSENSUS_EMBARGO_MS = 24 * 3600_000;
/** Same V6 ratings as the shadow challenger, with the conservative 24h embargo used in the study. */
export const CONSENSUS_V6_PARAMS: V6Params = { ...V6_SHADOW_PARAMS, availability: "embargo24h", leadMs: 0 };

export type ConsensusTarget = {
  id: string; scheduled_at: string | null; team1_id: string | null; team2_id: string | null;
  format: string | null; tier?: string | null; tournament?: { tier?: string | null } | null;
};

/** V6 team1 probability per target, from finished results whose start + 24h <= asOf. */
export function v6ConsensusProbabilities(history: readonly V6Raw[], targets: readonly ConsensusTarget[], asOf: number): Map<string, number> {
  const ok = targets.filter(t => t.team1_id && t.team2_id && t.team1_id !== t.team2_id && t.scheduled_at &&
    Number.isFinite(Date.parse(t.scheduled_at)) && /^bo[135]$/i.test(t.format ?? ""));
  if (!ok.length) return new Map();
  const { matches } = prepareV6(history.filter(h => h.status === "finished"));
  const past = matches.filter(m => m.at + CONSENSUS_EMBARGO_MS <= asOf);
  const tgt: V6Match[] = ok.map(t => ({ id: t.id, at: Math.max(asOf, Date.parse(t.scheduled_at!)), a: t.team1_id!, b: t.team2_id!,
    sa: 0, sb: 0, format: t.format!.toUpperCase() as V4Format, tier: tierIndex(t.tier ?? t.tournament?.tier ?? null) }));
  const only = new Set(tgt.map(t => t.id));
  const all = [...past.filter(m => !only.has(m.id)), ...tgt].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
  const out = new Map<string, number>();
  for (const r of walkV6(all, CONSENSUS_V6_PARAMS, { asOf, forecastOnly: only })) if (only.has(r.id)) out.set(r.id, r.p);
  return out;
}

/** Elite sub-band of the consensus pick: BOTH models give the side >= 70%.
 * Display/statistics only (same pick, same ledger row). Study bands
 * (scripts/research/consensus-explore.ts): 78,8% (n=113) exploration,
 * 72,6% (n=73) validation, 79,9% (n=134) test; ~3 per day. */
export const CONSENSUS_ELITE_MIN = 0.7;
export function consensusElite(eloP1: number | null | undefined, v6P1: number | null | undefined): boolean {
  const side = consensusSide(eloP1, v6P1);
  if (!side) return false;
  const e = side === "team1" ? eloP1! : 1 - eloP1!, v = side === "team1" ? v6P1! : 1 - v6P1!;
  return e >= CONSENSUS_ELITE_MIN && v >= CONSENSUS_ELITE_MIN;
}

/** Side both models agree on, or null. Never chooses against the recorded Elo. */
export function consensusSide(eloP1: number | null | undefined, v6P1: number | null | undefined): "team1" | "team2" | null {
  if (typeof eloP1 !== "number" || typeof v6P1 !== "number" || !Number.isFinite(eloP1) || !Number.isFinite(v6P1) ||
    eloP1 <= 0 || eloP1 >= 1 || v6P1 <= 0 || v6P1 >= 1) return null;
  if (eloP1 >= CONSENSUS_ELO_MIN && v6P1 >= CONSENSUS_V6_MIN) return "team1";
  if (1 - eloP1 >= CONSENSUS_ELO_MIN && 1 - v6P1 >= CONSENSUS_V6_MIN) return "team2";
  return null;
}
