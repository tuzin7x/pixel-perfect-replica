/**
 * Deterministic EVIDENCE rubric for a pre-game pick (0–3 bars).
 *
 * Evidence level describes how much verified, pre-kickoff data backs the
 * choice. It is NOT a win probability and never says "90% de chance".
 * Inputs are only dated facts available before kickoff. Market odds, team
 * popularity and nominal favouritism are deliberately absent from the input
 * type, so they can never raise the level.
 *
 * Rubric (conservative, every gate must pass):
 *  0 — no selected team ("Sem palpite fundamentado").
 *  1 — BAIXA: a team is selected but any gate for level 2 fails
 *      (limited sample, preliminary/exploratory lean, stale data, conflict).
 *  2 — MÉDIA: both teams >= MEDIUM_MIN_SERIES verified series, both with
 *      >= RECENT_MIN_SERIES series in the last 90 days, at least one
 *      independent pregame information channel (fresh dated Valve ranking,
 *      verified current PandaScore roster observations or verified starters),
 *      and no serious inconsistency. H2H is derived from the
 *      same match history as form, so it is context, never corroboration, i.e. the pick is not
 *      ranked >= RANK_CONFLICT_GAP positions below its opponent in a fresh
 *      ranking.
 *  3 — ALTA: level-2 gates plus both teams >= HIGH_MIN_SERIES series, >= 2
 *      corroborating sources, AND a recorded pre-match model probability
 *      whose model passed a real temporal holdout (modelValidated).
 */
export type EvidenceLevel = 0 | 1 | 2 | 3;

export const MEDIUM_MIN_SERIES = 5;
export const HIGH_MIN_SERIES = 10;
export const RECENT_MIN_SERIES = 2;
export const RANKING_MAX_AGE_DAYS = 45;
export const RANK_CONFLICT_GAP = 25;
/** Holdout gate for a validated model (same as the stake gate). */
export const VALIDATION_MIN_HOLDOUT = 40;
export const VALIDATION_MAX_BRIER = 0.25;

export interface EvidenceInput {
  side: "team1" | "team2" | null;
  kind: "recorded_model" | "exploratory_form" | "preliminary" | "neutral";
  form1: { played: number; last90Days: { played: number } };
  form2: { played: number; last90Days: { played: number } };
  h2hTotal: number;
  rank1: { position: number } | null;
  rank2: { position: number } | null;
  /** Publication date of the ranking snapshot (ISO). */
  rankingDate: string | null;
  /** Kickoff (or evaluation instant) in ms; freshness is measured against it. */
  asOf: number;
  modelValidated?: boolean | undefined;
  lineupsVerified?: boolean | undefined;
  /** Both PandaScore five-player rosters witnessed before this forecast.
   * A roster is NOT confirmation that these five actually started a match. */
  rostersVerified?: boolean | undefined;
}

export interface EvidenceGrade {
  level: EvidenceLevel;
  label: "Sem nível de evidência" | "Baixa evidência" | "Média evidência" | "Alta evidência";
  /** Short, data-based reasons shown only in the details view. */
  reasons: string[];
}

const LABELS: Record<EvidenceLevel, EvidenceGrade["label"]> = {
  0: "Sem nível de evidência", 1: "Baixa evidência", 2: "Média evidência", 3: "Alta evidência",
};

export function modelPassedHoldout(holdoutCount: unknown, holdoutBrier: unknown): boolean {
  const n = Number(holdoutCount), b = Number(holdoutBrier);
  return holdoutCount !== null && holdoutBrier !== null &&
    Number.isInteger(n) && Number.isFinite(b) && n >= VALIDATION_MIN_HOLDOUT &&
    b >= 0 && b <= VALIDATION_MAX_BRIER;
}

export function rankingFresh(rankingDate: string | null, asOf: number): boolean {
  if (!rankingDate || !Number.isFinite(asOf)) return false;
  const t = Date.parse(rankingDate);
  if (!Number.isFinite(t) || t > asOf) return false; // a ranking after kickoff is future data
  return asOf - t <= RANKING_MAX_AGE_DAYS * 86400_000;
}

export function gradeEvidence(input: EvidenceInput): EvidenceGrade {
  const out = (level: EvidenceLevel, reasons: string[]): EvidenceGrade =>
    ({ level, label: LABELS[level], reasons });
  // Audit Z4 (2026-11-14): the rubric grades the evidence of a CHOSEN side. Without a side it stays at
  // level 0 (no bars for a choice that does not exist) but never claims the sources are missing:
  // coverage (`evidence-coverage.ts`) is a separate axis and may be full.
  if (!input.side || input.kind === "neutral")
    return out(0, ["Nenhuma equipe escolhida: o nível de evidência só é graduado para um lado escolhido (não indica falta de fontes; veja a cobertura)."]);

  const p1 = Math.max(0, input.form1.played), p2 = Math.max(0, input.form2.played);
  const r1 = Math.max(0, input.form1.last90Days.played), r2 = Math.max(0, input.form2.last90Days.played);
  const freshRank = Boolean(input.rank1 && input.rank2) && rankingFresh(input.rankingDate, input.asOf);
  const corroboration: string[] = [];
  if (freshRank) corroboration.push("ranking Valve datado e recente para as duas equipes");
  if (input.lineupsVerified) corroboration.push("escalações titulares verificadas");
  if (input.rostersVerified) corroboration.push(
    "elencos oficiais observados antes da previsão (não são titulares confirmados)");

  const reasons = ["Séries verificadas antes do jogo: " + p1 + " × " + p2 + " (últimos 90 dias: " + r1 + " × " + r2 + ")."];
  const blockers: string[] = [];
  if (input.kind === "preliminary") blockers.push("estimativa preliminar com amostra mínima");
  if (Math.min(p1, p2) < MEDIUM_MIN_SERIES) blockers.push("menos de " + MEDIUM_MIN_SERIES + " séries para pelo menos uma equipe");
  if (Math.min(r1, r2) < RECENT_MIN_SERIES) blockers.push("pouca atividade recente (90 dias) de pelo menos uma equipe");
  if (!corroboration.length) blockers.push(
    "sem ranking recente, elenco oficial anterior à previsão ou titulares confirmados");
  if (freshRank && input.rank1 && input.rank2) {
    const picked = input.side === "team1" ? input.rank1.position : input.rank2.position;
    const other = input.side === "team1" ? input.rank2.position : input.rank1.position;
    if (picked - other >= RANK_CONFLICT_GAP) blockers.push("ranking Valve recente contradiz fortemente a escolha");
  }
  if (input.rank1 && input.rank2 && !freshRank) reasons.push("Ranking Valve desatualizado ou sem data: não conta como evidência.");
  if (input.h2hTotal > 0) reasons.push("H2H: " + input.h2hTotal + (input.h2hTotal === 1 ? " série" : " séries") +
    " na mesma base de resultados (contexto, não conta como fonte independente).");
  if (corroboration.length) reasons.push("Corroboração: " + corroboration.join("; ") + ".");

  if (blockers.length) return out(1, [...reasons, "Limitado a baixa evidência: " + blockers.join("; ") + "."]);

  const high = Math.min(p1, p2) >= HIGH_MIN_SERIES && corroboration.length >= 2 &&
    input.kind === "recorded_model" && input.modelValidated === true;
  if (high) return out(3, [...reasons, "Previsão registrada antes do jogo por modelo validado em holdout temporal."]);
  reasons.push(input.kind === "recorded_model"
    ? "Alta evidência exige modelo validado em holdout temporal, " + HIGH_MIN_SERIES + "+ séries por equipe e duas fontes de corroboração."
    : "Leitura de forma não calibrada: alta evidência só com modelo validado.");
  return out(2, reasons);
}
