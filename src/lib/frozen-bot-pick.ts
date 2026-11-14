import { consensusElite } from "./engine/consensus";
import { parseFinVerdict, type FinVerdict } from "./engine/financial-eligibility";
/**
 * Officially stored pregame opinions are append-only. A live match MUST reuse
 * the original side, never recompute a selection from the live score/odds.
 * Source can be a legacy exploratory opinion; do not label it validated.
 */
export type FrozenBotOpinion = {
  match_id: string;
  team1_id: string;
  team2_id: string;
  picked_team_id: string | null;
  scheduled_at: string;
  recorded_at: string;
  kind: string;
  basis: string | null;
  outcome: string;
  inputs: unknown;
};

export type FrozenBotPick = {
  side: "team1" | "team2";
  /** Frozen recorded-model forecast, NEVER an odds-implied chance. */
  percent: number | null;
  /** Unrounded picked-side probability frozen in `inputs.probability1` (oriented to the pick). */
  probability?: number | null;
  source: "model" | "form";
  /** Snapshot is historical, not necessarily validated by the current Elo rubric. */
  validated: false;
  recordedAt: string;
  /** Ledger tier of the recorded pick (model/consensus/moderate/ml/ensemble/lean); null for legacy opinions. */
  basis?: "model" | "consensus" | "moderate" | "ml" | "ensemble" | "lean" | null;
  /** Consensus Elite sub-band, from the probabilities frozen in the opinion. */
  elite?: boolean;
  /** fin-v1 financial verdict frozen at recording (`inputs.financial`); null for older records.
   * Separate from the pick: it never changes the side or hides the pick. */
  financial?: FinVerdict | null;
};

/** Every basis of an official recorded pick (policy p11 added "lean", the low-confidence inclination of the
 * tiers S/1/2/3 with a Polymarket price). One list for display and ledger readers. */
export const OFFICIAL_BASES: ReadonlySet<string> = new Set(["model", "consensus", "moderate", "ml", "ensemble", "lean"]);

export type FrozenFixture = {
  id: string;
  team1_id: string | null;
  team2_id: string | null;
};

/** The ledger row belongs to THIS fixture as it is now: same id and the same two teams (slots may
 * be swapped). A replaced team never fits (R16). Identity only, no clock (audit Z2). */
export function ledgerRowFitsFixture(o: FrozenBotOpinion | null | undefined, match: FrozenFixture): boolean {
  return !!o && !!match.team1_id && !!match.team2_id && match.team1_id !== match.team2_id &&
    o.match_id === match.id && !!o.team1_id && !!o.team2_id &&
    (o.team1_id === match.team1_id && o.team2_id === match.team2_id ||
      o.team1_id === match.team2_id && o.team2_id === match.team1_id);
}

export function frozenBotPickFromOpinion(
  o: FrozenBotOpinion | null | undefined,
  match: FrozenFixture,
  now: number,
): FrozenBotPick | null {
  if (!o || !ledgerRowFitsFixture(o, match) ||
    !Number.isFinite(now) || o.outcome === "void" || o.outcome === "abstained" ||
    !o.picked_team_id) return null;
  const recorded = Date.parse(o.recorded_at), kickoff = Date.parse(o.scheduled_at);
  if (!Number.isFinite(recorded) || !Number.isFinite(kickoff) ||
    recorded >= kickoff || recorded > now) return null;
  const side = o.picked_team_id === match.team1_id ? "team1" :
    o.picked_team_id === match.team2_id ? "team2" : null;
  if (!side) return null;

  let percent: number | null = null;
  let probability: number | null = null;
  let elite = false;
  // Numeric probabilities exist only for independently saved model forecasts.
  // Preliminary form or an old hypothesis must not inherit the market price.
  // p11 lean: a % only when the lean came from a model with the sample gate met (R15, `leanShowPercent`).
  const leanHidden = o.basis === "lean" && o.inputs && typeof o.inputs === "object" && !Array.isArray(o.inputs) &&
    (o.inputs as Record<string, unknown>)["leanShowPercent"] !== true;
  if (o.kind === "recorded_model" && OFFICIAL_BASES.has(o.basis ?? "") && !leanHidden &&
    o.inputs && typeof o.inputs === "object" && !Array.isArray(o.inputs)) {
    const raw = (o.inputs as Record<string, unknown>)["probability1"];
    const p = typeof raw === "number" ? raw :
      typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
    if (Number.isFinite(p) && p > 0 && p < 1) {
      const chosen = o.picked_team_id === o.team1_id ? p : 1 - p;
      probability = chosen;
      percent = Math.round(chosen * 1000) / 10;
      const c = (o.inputs as Record<string, unknown>)["consensusP1"];
      elite = o.basis === "consensus" && typeof c === "number" && consensusElite(p, c);
    }
  }
  const financial = o.inputs && typeof o.inputs === "object" && !Array.isArray(o.inputs)
    ? parseFinVerdict((o.inputs as Record<string, unknown>)["financial"]) : null;
  const ledgerBasis = o.kind === "recorded_model" && OFFICIAL_BASES.has(o.basis ?? "")
    ? o.basis as NonNullable<FrozenBotPick["basis"]> : null;
  return {
    side, percent, probability, source: o.kind === "recorded_model" && o.basis === "model" ?
      "model" : "form",
    validated: false, recordedAt: o.recorded_at, basis: ledgerBasis, elite,
    // Only records made under fin-v1 carry a verdict; older ones keep their exact shape.
    ...(financial ? { financial } : {}),
  };
}
