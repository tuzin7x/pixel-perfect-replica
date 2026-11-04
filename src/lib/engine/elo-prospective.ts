import { wilson } from "./ai-v4-lab";
import { ELO_VERSION } from "./elo";

/** Genuine pregame, settled-as-of observations. Never train or tune on these rows. */
export type EloProspectiveRow = {
  id: string;
  match_id: string;
  model_version_id: string;
  is_pre_match: boolean;
  created_at: string;
  resolved_at: string | null;
  team1_win_prob: number | string | null;
  actual_winner_team_id: string | null;
  inputs_snapshot: unknown;
};

export const ELO_PROSPECTIVE_MIN_N = 200;
export const ELO_PROSPECTIVE_MIN_DECIDED = 160;
export const ELO_PROSPECTIVE_MAX_BRIER = 0.24;
export const ELO_PROSPECTIVE_MIN_WILSON_LOWER = 0.5;

export type EloProspectiveMetrics = {
  recorded: number;
  pending: number;
  excluded: number;
  duplicated: number;
  n: number;
  correct: number;
  decided: number;
  accuracy: number | null;
  brier: number | null;
  logLoss: number | null;
  wilson95: { lower: number; upper: number } | null;
  eligible: boolean;
  reason: string;
  firstRecordedAt: string | null;
  lastSettledAt: string | null;
};

/** A probability alone does not prove a predictive edge.
 * An Elo forecast is eligible for a *new* public recommendation only after
 * 200 distinct, independently registered and officially resolved pregame
 * fixtures with an acceptable Brier and a Wilson bound above chance.
 * All tests use a frozen, auditable model version; market odds are absent.
 */
export function prospectiveEloValidated(x: {
  n: unknown; decided: unknown; brier: unknown; wilsonLower: unknown;
}): boolean {
  const n = Number(x.n), d = Number(x.decided), b = Number(x.brier), w = Number(x.wilsonLower);
  return x.n !== null && x.n !== undefined &&
    x.decided !== null && x.decided !== undefined &&
    x.brier !== null && x.brier !== undefined &&
    x.wilsonLower !== null && x.wilsonLower !== undefined &&
    Number.isInteger(n) && n >= ELO_PROSPECTIVE_MIN_N &&
    Number.isInteger(d) && d <= n &&
    d >= Math.max(ELO_PROSPECTIVE_MIN_DECIDED, Math.ceil(n * 0.8)) &&
    Number.isFinite(b) && b >= 0 && b <= ELO_PROSPECTIVE_MAX_BRIER &&
    Number.isFinite(w) && w > ELO_PROSPECTIVE_MIN_WILSON_LOWER && w <= 1;
}

type Valid = { id: string; matchId: string; p: number; result: 0 | 1; created: string; settled: string };

function scoreable(row: EloProspectiveRow, asOf: number): Valid | null {
  const snap = row.inputs_snapshot;
  if (!snap || typeof snap !== "object" || Array.isArray(snap)) return null;
  const s = snap as Record<string, unknown>;
  const kickoff = typeof s["fixtureScheduledAt"] === "string" ? Date.parse(s["fixtureScheduledAt"]) : NaN;
  const created = Date.parse(row.created_at), settled = Date.parse(row.resolved_at ?? "");
  const p = row.team1_win_prob === null ? NaN : Number(row.team1_win_prob);
  const a = s["team1Id"], b = s["team2Id"];
  if (row.model_version_id !== ELO_VERSION || !row.is_pre_match ||
    s["version"] !== ELO_VERSION || s["source"] !== "internal_finished_matches" ||
    typeof a !== "string" || typeof b !== "string" || a === b ||
    !row.id || !row.match_id || !row.actual_winner_team_id ||
    (row.actual_winner_team_id !== a && row.actual_winner_team_id !== b) ||
    !Number.isFinite(kickoff) || !Number.isFinite(created) || !Number.isFinite(settled) ||
    !(created < kickoff && kickoff < settled && settled <= asOf) ||
    !(p > 0 && p < 1) || !Number.isFinite(p)) return null;
  return { id: row.id, matchId: row.match_id, p, result: row.actual_winner_team_id === a ? 1 : 0,
    created: row.created_at, settled: row.resolved_at! };
}

/** Read-only prospective scoring. No filtering by winner/favorite or model's pick side.
 * Duplicate fixture IDs are excluded entirely, not cherry-picked.
 */
export function evaluateProspectiveElo(rows: readonly EloProspectiveRow[], asOf: number): EloProspectiveMetrics {
  if (!Number.isFinite(asOf)) throw new Error("Instante de avaliação inválido.");
  const groups = new Map<string, Valid[]>();
  let pending = 0, excluded = 0;
  for (const row of rows) {
    if (!row.resolved_at || Date.parse(row.resolved_at) > asOf) { pending++; continue; }
    const valid = scoreable(row, asOf);
    if (!valid) { excluded++; continue; }
    groups.set(valid.matchId, [...(groups.get(valid.matchId) ?? []), valid]);
  }
  const unique: Valid[] = [];
  let duplicated = 0;
  for (const group of groups.values()) {
    if (group.length !== 1) duplicated += group.length;
    else unique.push(group[0]!);
  }
  unique.sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  const n = unique.length;
  let brier = 0, loss = 0, correct = 0, decided = 0;
  for (const item of unique) {
    const y = item.result, p = item.p;
    brier += (p - y) ** 2;
    loss += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    if (p !== 0.5) {
      decided++;
      if ((p > 0.5) === (y === 1)) correct++;
    }
  }
  const interval = wilson(correct, decided);
  const brierAvg = n ? brier / n : null;
  const eligible = prospectiveEloValidated({
    n, decided, brier: brierAvg, wilsonLower: interval?.lower ?? null,
  });
  const reason = eligible
    ? "Critérios prospectivos atingidos; ainda requer evidência individual por partida."
    : n < ELO_PROSPECTIVE_MIN_N
      ? `Aguardando ${ELO_PROSPECTIVE_MIN_N - n} séries prospectivas liquidadas.`
      : decided < Math.max(ELO_PROSPECTIVE_MIN_DECIDED, Math.ceil(n * 0.8))
        ? "Poucas decisões efetivas: empates de 50% não validam escolhas de vencedores."
      : brierAvg === null || brierAvg > ELO_PROSPECTIVE_MAX_BRIER
        ? "Calibração prospectiva insuficiente; o Elo permanece sem recomendação validada."
        : "Intervalo de confiança da acurácia ainda inclui desempenho ao acaso.";
  const lastSettledAt = unique.length
    ? unique.reduce((a, b) => a.settled > b.settled ? a : b).settled : null;
  return {
    recorded: rows.length, pending, excluded, duplicated, n, correct, decided,
    accuracy: decided ? correct / decided : null, brier: brierAvg,
    logLoss: n ? loss / n : null, wilson95: interval, eligible, reason,
    firstRecordedAt: unique[0]?.created ?? null, lastSettledAt,
  };
}
