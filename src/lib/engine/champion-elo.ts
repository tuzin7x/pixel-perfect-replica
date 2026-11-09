/**
 * Source of the Elo number behind the Elo-based pick tiers (model / moderate /
 * consensus), policy p6 (quant review 2026-11-09).
 *
 * Before p6 the pick froze `predictions.team1_win_prob`, written once and often
 * days before kickoff, while the evaluated champion is the shadow row
 * `elo-series-v1/k24` recorded at T-24h; the two differed in 25 of 59 fixtures.
 * From p6 the pick uses the champion shadow row recorded before the pick
 * (created before kickoff and not after `now`), oriented to the fixture's
 * current team1; only when that row does not exist yet does it fall back to the
 * newest registered prediction (the previous source). Pure; no odds input.
 */
export type EloSourceKind = "shadow_champion" | "prediction";
export type EloSource = { kind: EloSourceKind; version: string; p1: number; recordedAt: string };

export type ChampionShadowRow = { model_version: string; team1_prob: unknown; created_at: string };

const valid = (p: number) => Number.isFinite(p) && p > 0 && p < 1;

/**
 * `prediction` is the integrity-checked registered Elo prediction (null = no
 * recorded model, then nothing changes: no shadow row can create a pick on its
 * own, because the validation gate reads the registered prediction).
 * `shadow` must already be oriented to the fixture's current team1.
 */
export function championEloSource(
  prediction: { p1: number; version: string; recordedAt: string } | null,
  shadow: ChampionShadowRow | null | undefined,
  kickoff: number,
  now: number,
): EloSource | null {
  if (!prediction || !valid(prediction.p1)) return null;
  if (shadow) {
    const p = Number(shadow.team1_prob), at = Date.parse(shadow.created_at);
    if (valid(p) && Number.isFinite(at) && at < kickoff && at <= now)
      return { kind: "shadow_champion", version: shadow.model_version, p1: p, recordedAt: shadow.created_at };
  }
  return { kind: "prediction", version: prediction.version, p1: prediction.p1, recordedAt: prediction.recordedAt };
}
