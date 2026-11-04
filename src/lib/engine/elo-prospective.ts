import { wilson } from "./ai-v4-lab";
import { ELO_VERSION } from "./elo";
import { stageKind } from "./v5-lab";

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
  /** Official format fallback for historical predictions predating frozen format. */
  match?: { format: string | null; stage?: string | null } | null;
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
  diagnostics: EloErrorDiagnostics;
};

export const ELO_ERROR_FORMATS = ["BO1","BO3","BO5","Sem formato"] as const;
export const ELO_ERROR_CONFIDENCE = ["50–54%","55–59%","60–64%","65%+"] as const;
export const ELO_ERROR_RATING_GAPS = ["0–49 Elo","50–99 Elo","100+ Elo","Sem rating"] as const;
export const ELO_ERROR_RECENT_FORM = ["Diferença <20 pp","Diferença ≥20 pp","Sem forma congelada"] as const;
export const ELO_ERROR_STAGES = ["Grupos / Play-In","Playoffs","Fase desconhecida"] as const;
export const ELO_ERROR_TRAJECTORY = ["Melhora prévia entre fases","Sem melhora prévia","Histórico de fases insuficiente"] as const;
export type EloSegmentStats = {
  n: number; decided: number; correct: number; accuracy: number | null;
  brier: number | null; wilson95: { lower: number; upper: number } | null;
};
export type EloErrorDiagnostics = {
  byFormat: Record<typeof ELO_ERROR_FORMATS[number], EloSegmentStats>;
  byConfidence: Record<typeof ELO_ERROR_CONFIDENCE[number], EloSegmentStats>;
  byRatingGap: Record<typeof ELO_ERROR_RATING_GAPS[number], EloSegmentStats>;
  byRecentForm: Record<typeof ELO_ERROR_RECENT_FORM[number], EloSegmentStats>;
  byStage: Record<typeof ELO_ERROR_STAGES[number], EloSegmentStats>;
  byStageTrajectory: Record<typeof ELO_ERROR_TRAJECTORY[number], EloSegmentStats>;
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

type Valid = {
  id: string; matchId: string; p: number; result: 0 | 1; created: string; settled: string;
  format: typeof ELO_ERROR_FORMATS[number];
  ratingGap: number | null;
  recentFormDiff: number | null;
  stage: typeof ELO_ERROR_STAGES[number];
  trajectory: typeof ELO_ERROR_TRAJECTORY[number];
};

function numeric(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function frozenRecentDiff(snapshot: Record<string, unknown>, created: number, kickoff: number): number | null {
  const f = snapshot["recentForm"];
  if (!f || typeof f !== "object" || Array.isArray(f)) return null;
  const o = f as Record<string, unknown>;
  if (o["embargoHours"] !== 24 || o["maxSeries"] !== 5 ||
    !o["team1"] || !o["team2"]) return null;
  const a = o["team1"] as Record<string, unknown>, b = o["team2"] as Record<string, unknown>;
  const pa = numeric(a["played"]), pb = numeric(b["played"]);
  const wa = numeric(a["wins"]), wb = numeric(b["wins"]);
  if (pa === null || pb === null || wa === null || wb === null ||
    !Number.isInteger(pa) || !Number.isInteger(pb) || !Number.isInteger(wa) || !Number.isInteger(wb) ||
    pa < 3 || pb < 3 || pa > 5 || pb > 5 ||
    wa < 0 || wa > pa || wb < 0 || wb > pb ||
    typeof o["cutoffAt"] !== "string" || !Number.isFinite(Date.parse(o["cutoffAt"])) ||
    // A genuine frozen form cannot see any result younger than T-24h
    // when the forecast was recorded, even for a fixture days in the future.
    Date.parse(o["cutoffAt"]) > Math.min(created, kickoff) - 24 * 3_600_000) return null;
  return Math.abs(wa / pa - wb / pb);
}

/** Frozen group vs playoff trend for at least one identified team, available
 * before this prediction. This is descriptive, NOT causal and not model input.
 * Missing/legacy/late snapshots are always shown as insufficient.
 */
function stageTrajectoryCategory(s: Record<string, unknown>, created: number, kickoff: number):
  typeof ELO_ERROR_TRAJECTORY[number] {
  const fallback = "Histórico de fases insuficiente";
  const raw = s["stageTrajectory"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const t = raw as Record<string, unknown>;
  if (t["version"] !== "stage-trajectory-v1" || typeof t["tournamentId"] !== "string" ||
    !t["tournamentId"] ||
    typeof t["recordedAt"] !== "string" || typeof t["resultCutoffAt"] !== "string") return fallback;
  const recorded = Date.parse(t["recordedAt"]), cutoff = Date.parse(t["resultCutoffAt"]);
  if (!Number.isFinite(recorded) || !Number.isFinite(cutoff) ||
    recorded > created || recorded >= kickoff ||
    cutoff > recorded - 24 * 3_600_000) return fallback;

  const phaseDelta = (team: unknown): number | null => {
    if (!team || typeof team !== "object" || Array.isArray(team)) return null;
    const x = team as Record<string, unknown>;
    const stats = (name: "group" | "playoff") => {
      const v = x[name];
      if (!v || typeof v !== "object" || Array.isArray(v)) return null;
      const o = v as Record<string, unknown>;
      const played = numeric(o["played"]), wins = numeric(o["wins"]);
      if (played === null || wins === null ||
        !Number.isInteger(played) || !Number.isInteger(wins) ||
        played < 3 || wins < 0 || wins > played) return null;
      return wins / played;
    };
    const group = stats("group"), playoff = stats("playoff");
    return group === null || playoff === null ? null : playoff - group;
  };
  const deltas = [phaseDelta(t["team1"]), phaseDelta(t["team2"])].filter((n): n is number => n !== null);
  if (!deltas.length) return fallback;
  return deltas.some(n => n >= 0.2) ? "Melhora prévia entre fases" : "Sem melhora prévia";
}

function summarizeSegment(items: readonly Valid[]): EloSegmentStats {
  let brier = 0, decided = 0, correct = 0;
  for (const item of items) {
    brier += (item.p - item.result) ** 2;
    if (item.p !== 0.5) {
      decided++;
      if ((item.p > 0.5) === (item.result === 1)) correct++;
    }
  }
  return { n: items.length, decided, correct, accuracy: decided ? correct / decided : null,
    brier: items.length ? brier / items.length : null, wilson95: wilson(correct, decided) };
}

function buildErrorDiagnostics(unique: readonly Valid[]): EloErrorDiagnostics {
  const make = <K extends string>(labels: readonly K[], segment: (v: Valid) => K): Record<K, EloSegmentStats> =>
    Object.fromEntries(labels.map(k => [k, summarizeSegment(unique.filter(v => segment(v) === k))])) as Record<K, EloSegmentStats>;
  return {
    byFormat: make(ELO_ERROR_FORMATS, v => v.format),
    byConfidence: make(ELO_ERROR_CONFIDENCE, v => {
      const confidence = Math.max(v.p, 1 - v.p);
      return confidence < .55 ? "50–54%" : confidence < .60 ? "55–59%" :
        confidence < .65 ? "60–64%" : "65%+";
    }),
    byRatingGap: make(ELO_ERROR_RATING_GAPS, v => {
      if (v.ratingGap === null) return "Sem rating";
      return v.ratingGap < 50 ? "0–49 Elo" : v.ratingGap < 100 ? "50–99 Elo" : "100+ Elo";
    }),
    byRecentForm: make(ELO_ERROR_RECENT_FORM, v =>
      v.recentFormDiff === null ? "Sem forma congelada" :
      v.recentFormDiff < .2 ? "Diferença <20 pp" : "Diferença ≥20 pp",
    ),
    byStage: make(ELO_ERROR_STAGES, v => v.stage),
    byStageTrajectory: make(ELO_ERROR_TRAJECTORY, v => v.trajectory),
  };
}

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
  // Historical series often lack matchFormat, because this context only
  // started being frozen in newer predictions. The official match format is
  // a descriptive fallback, NEVER an input to model validation or scoring.
  const rawFormat = Object.prototype.hasOwnProperty.call(s,"matchFormat")
    ? s["matchFormat"] : row.match?.format;
  const fmt = typeof rawFormat === "string" ? rawFormat.toUpperCase() : "";
  const format: Valid["format"] = fmt === "BO1" || fmt === "BO3" || fmt === "BO5" ? fmt : "Sem formato";
  const r1 = numeric(s["team1Rating"]), r2 = numeric(s["team2Rating"]);
  const ratingGap = r1 === null || r2 === null || r1 < 0 || r2 < 0 ? null : Math.abs(r1 - r2);
  return { id: row.id, matchId: row.match_id, p, result: row.actual_winner_team_id === a ? 1 : 0,
    created: row.created_at, settled: row.resolved_at!, format, ratingGap,
    recentFormDiff: frozenRecentDiff(s, created, kickoff),
    stage: (() => {
      const raw = Object.prototype.hasOwnProperty.call(s,"matchStage")
        ? s["matchStage"] : row.match?.stage;
      const phase = typeof raw === "string" ? stageKind(raw) : "unknown";
      return phase === "group" ? "Grupos / Play-In" :
        phase === "playoff" ? "Playoffs" : "Fase desconhecida";
    })(),
    trajectory: stageTrajectoryCategory(s, created, kickoff),
  };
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
    diagnostics: buildErrorDiagnostics(unique),
  };
}
