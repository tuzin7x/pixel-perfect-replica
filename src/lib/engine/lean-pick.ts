/**
 * Policy p11 (owner decision 2026-11-14, pre-registered in docs/agents/diario-decisoes.md): every fixture of
 * the Painel tiers S, 1, 2 and 3 (PandaScore tiers s, a, b, c) that HAS a verified Polymarket price gets a
 * pick. When the established tiers all abstain (bot validated >= 58% / moderate >= 60% / consensus, ML >= 60%,
 * ensemble >= 65%), the fixture is recorded with a LEAN ("inclinação"): the side a model favours, in this
 * fixed order:
 *   1. champion Elo `elo-series-v1/k24` (the bot's own model, `assessment.kind === "recorded_model"`);
 *   2. calibrated ensemble `ensemble-v1/elo-glicko-ctx`;
 *   3. ML forecast of the shown revision (the same first family forecast the ML tier reads);
 *   4. recent form (no model at all): the smoothed win-rate gap of the assessment, never a probability.
 * Odds never choose the side or the order (R25): the market only decides eligibility (p8). Measured before
 * the decision (abstentions with Elo and ensemble, finished, 2026-11-06..14): the Elo side won 39/70 (55.7%);
 * when Elo and ensemble disagree both are ~50% (12/23 and 11/23). A lean is a low-confidence pick by design.
 * Pure; tested in lean-pick.test.ts.
 */
export const LEAN_TIERS: ReadonlySet<string> = new Set(["s", "a", "b", "c"]);
export type LeanSource = "elo" | "ensemble" | "ml" | "form";
export type LeanPick = {
  side: "team1" | "team2";
  source: LeanSource;
  /** Team 1 probability of the source model; null for form (an index, not a calibrated probability). */
  p1: number | null;
  /** The smoothed form index used when `source` is "form" (audit only). */
  formP1: number | null;
  /** R15: a % is shown only for a model source with the moderate sample gate met. */
  showPercent: boolean;
};

export const LEAN_SOURCE_LABEL: Record<LeanSource, string> = {
  elo: "Elo campeão", ensemble: "ensemble calibrado", ml: "Machine Learning", form: "forma recente (sem modelo)",
};

export function leanTierEligible(tier: unknown): boolean {
  return typeof tier === "string" && LEAN_TIERS.has(tier.trim().toLowerCase());
}

const prob = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null);

/** First source (fixed order) whose probability is not exactly 50%; null when nothing leans either way. */
export function leanPick(i: { eloP1: number | null | undefined; ensembleP1: number | null | undefined; mlP1: number | null | undefined;
  formP1: number | null | undefined; sampleOk: boolean }): LeanPick | null {
  const order: [LeanSource, number | null][] = [["elo", prob(i.eloP1)], ["ensemble", prob(i.ensembleP1)], ["ml", prob(i.mlP1)], ["form", prob(i.formP1)]];
  for (const [source, p] of order) {
    if (p === null || p === 0.5) continue;
    const model = source !== "form";
    return { side: p > 0.5 ? "team1" : "team2", source, p1: model ? p : null, formP1: model ? null : p, showPercent: model && i.sampleOk };
  }
  return null;
}

/** Like a p10 abstention, a lean waits until T-1h while any model input is still missing (`missing` from
 * `missingModelInputs`: champion Elo, ensemble, ML of the shown revision): a late input may still produce a
 * real tier (ML >= 60%, ensemble >= 65%, Elo tiers) or move the lean to the bot's own model. From T-1h the
 * lean is recorded with what exists. With every input present it is recorded at once. */
export function leanWaits(_lean: LeanPick, missing: readonly string[], scheduledAt: string, now: number, deferMs: number): boolean {
  return missing.length > 0 && Date.parse(scheduledAt) - now > deferMs;
}

/** The smoothed recent-form index the assessment uses ((wins+4)/(played+8) gap, mapped to 0.44..0.56):
 * exactly 0.5 when there is no gap. Context for a lean when no model exists, never a calibrated %. */
export function formLeanP1(f1: { wins?: number; played?: number } | null | undefined, f2: { wins?: number; played?: number } | null | undefined): number {
  const s = (f: { wins?: number; played?: number } | null | undefined) => {
    const w = Number(f?.wins ?? 0), n = Number(f?.played ?? 0);
    return Number.isFinite(w) && Number.isFinite(n) && n >= 0 && w >= 0 && w <= n ? (w + 4) / (n + 8) : 0.5;
  };
  const gap = s(f1) - s(f2);
  if (gap === 0) return 0.5;
  return Math.round(Math.max(0.44, Math.min(0.56, 0.5 + gap * 0.23)) * 1000) / 1000;
}
