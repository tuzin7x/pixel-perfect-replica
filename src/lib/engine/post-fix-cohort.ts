/**
 * Post-fix prospective cohort (amendment of 2026-11-14, review of the r6 report). Pure, read-only.
 *
 * Until the ML dataset fix (PR #221) the runner forecast from a history that kept only the OLDEST 40 000
 * finished matches. ML versions changed revision (r6), but the research shadows `contextual-critic-v1/*`
 * kept their names, so a name never separates rows computed before and after the fix. A row belongs to the
 * post-fix cohort only when its own provenance (`inputs.run`) proves it: the dataset is read once at the START
 * of a cs2-ml.yml run, so the run that recorded the row decides which history it used. Rows outside the cohort
 * are never rewritten or re-recorded (shadow_forecasts is append-only and records a fixture/version once):
 * they are only left out of the readings, with the reason counted.
 *
 * The same holds for the player-form shadow `lgbm-players-v1` (and its base), recorded by the runner from the
 * same dataset.
 *
 * Mirror for audits: scripts/research/coorte-pos-correcao.sql (same constants, pinned by a test).
 */
import { SHADOW_CHAMPION } from "./shadow-forecast";

export const DATASET_FIX = {
  pr: 221,
  mergeSha: "cdc34427c40cb748d0a9e1ecc544c392f300add5",
  deployment: "ac7da3d2-094d-4aeb-a39b-41a9c852fd0a",
  /** The previous deployment (562f59ca) was still served at this instant (HTTP Date header of a read). */
  oldServedAt: "2026-11-14T19:18:15Z",
  /** The fixed deployment was served at this instant (request time inside its signed deployment id). The
   * publication happened in (oldServedAt, newServedAt]; rows recorded before newServedAt are left out. */
  newServedAt: "2026-11-14T19:18:38Z",
  /** cs2-ml.yml run ids grow with creation time. #176 (created 19:01:50Z, ended 19:03:55Z) is the last run
   * created before the publication and #177 (created 19:18:56Z) the first after it; no cs2-ml.yml run
   * existed between 19:03:55Z and 19:18:56Z. */
  lastPreFixRunId: 43629837140,
  firstPostFixRunId: 43631415070,
  /** Revision of the ML versions trained on the complete history (PIPELINE_REV). */
  mlRev: "r6-2026-11-14",
} as const;

/** The paired reference of every prospective reading (R27, contextual pre-registration). */
export const COHORT_CHAMPION = SHADOW_CHAMPION;

export type CohortRow = {
  match_id: string;
  model_version: string;
  created_at: string;
  team1_id: string | null;
  team2_id: string | null;
  team1_prob: number | string | null;
  outcome?: string | null;
  team1_won?: boolean | null;
  settled_at?: string | null;
  inputs?: unknown;
};

export type CohortExclusion = "sem_run" | "run_anterior_a_correcao" | "gravada_antes_da_publicacao" | "revisao_diferente";
export type PairExclusion = "sem_referencia" | "nao_liquidada" | "times_diferentes" | "duplicada";

export type RunRef = { runId: number | null; codeSha: string | null; dataHash: string | null };

/** `inputs.run` of a runner row: GitHub run id (digits only), code sha and dataset digest. */
export function runOf(inputs: unknown): RunRef {
  const run = inputs && typeof inputs === "object" && !Array.isArray(inputs) ? (inputs as Record<string, unknown>)["run"] : null;
  const r = run && typeof run === "object" && !Array.isArray(run) ? (run as Record<string, unknown>) : {};
  const id = typeof r["runId"] === "string" || typeof r["runId"] === "number" ? String(r["runId"]) : "";
  const sha = typeof r["codeSha"] === "string" && /^[0-9a-f]{7,40}$/.test(r["codeSha"]) ? r["codeSha"] : null;
  const hash = typeof r["dataHash"] === "string" && r["dataHash"] ? r["dataHash"] : null;
  return { runId: /^\d{1,19}$/.test(id) ? Number(id) : null, codeSha: sha, dataHash: hash };
}

/**
 * Why a row is outside the post-fix cohort, or null when it is inside. `rev` is the ML revision of the row's
 * version (`ml_model_versions.params.rev`); pass undefined for research shadows (no revision).
 */
export function postFixExclusion(row: Pick<CohortRow, "created_at" | "inputs">, rev?: string | null): CohortExclusion | null {
  const run = runOf(row.inputs);
  if (run.runId === null) return "sem_run";
  if (run.runId < DATASET_FIX.firstPostFixRunId) return "run_anterior_a_correcao";
  const at = Date.parse(row.created_at);
  if (!Number.isFinite(at) || at < Date.parse(DATASET_FIX.newServedAt)) return "gravada_antes_da_publicacao";
  if (rev !== undefined && rev !== DATASET_FIX.mlRev) return "revisao_diferente";
  return null;
}

const tally = <K extends string>(): Record<K, number> => ({}) as Record<K, number>;

/** Splits rows into the cohort and counted exclusions. Never mutates its input. */
export function postFixCohort<R extends CohortRow>(rows: readonly R[], revOf?: (version: string) => string | null | undefined):
  { kept: R[]; excluded: Partial<Record<CohortExclusion, number>> } {
  const kept: R[] = [];
  const excluded = tally<CohortExclusion>();
  for (const r of rows) {
    const why = postFixExclusion(r, revOf ? (revOf(r.model_version) ?? null) : undefined);
    if (why) excluded[why] = (excluded[why] ?? 0) + 1;
    else kept.push(r);
  }
  return { kept, excluded };
}

const prob = (x: unknown): number | null => {
  const p = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : NaN;
  return Number.isFinite(p) && p > 0 && p < 1 ? p : null;
};
const settled = (r: CohortRow) => r.outcome === "settled" && typeof r.team1_won === "boolean" && prob(r.team1_prob) !== null;
/** Instant of a timestamp in either form the readers see (PostgREST "…T…+00:00" or SQL "… …+00"); invalid -> +Infinity. */
const ms = (x: string | null | undefined): number => { const t = x ? Date.parse(x) : NaN; return Number.isFinite(t) ? t : Infinity; };

/** Champion probability for the row's team 1: same pair, swapped pair, or null (a replaced team never pairs). */
export function orientToRow(champ: Pick<CohortRow, "team1_id" | "team2_id" | "team1_prob">, row: Pick<CohortRow, "team1_id" | "team2_id">): number | null {
  const q = prob(champ.team1_prob);
  if (q === null || !champ.team1_id || !champ.team2_id || !row.team1_id || !row.team2_id) return null;
  if (champ.team1_id === row.team1_id && champ.team2_id === row.team2_id) return q;
  if (champ.team1_id === row.team2_id && champ.team2_id === row.team1_id) return 1 - q;
  return null;
}

export type CohortPair = { match_id: string; group: string; version: string; p: number; y: 0 | 1; q: number; known: string };

/**
 * Pairs cohort rows with a reference on the same fixture, like the Python family record (`paired_rows`):
 * one row per (group, fixture), the FIRST recorded (policy p4; `group` = ML family or shadow name), both rows
 * settled, the reference oriented to the row's teams, ordered by when the pair's result became known (later
 * settled_at, then fixture id) so a late settlement never changes the first c pairs of a checkpoint.
 * The reference is the champion Elo (unaffected by the dataset defect) for ML and contextual readings; the
 * player-form shadow is read against its own base (`lgbm-players-v1/base`), which must ALSO come from the
 * post-fix cohort (it is computed from the same dataset).
 */
export function pairWithReference(cohort: readonly CohortRow[], reference: readonly CohortRow[], groupOf: (version: string) => string,
  referenceVersion: string = COHORT_CHAMPION): { pairs: CohortPair[]; excluded: Partial<Record<PairExclusion, number>> } {
  const excluded = tally<PairExclusion>();
  const bump = (k: PairExclusion) => { excluded[k] = (excluded[k] ?? 0) + 1; };
  const champ = new Map<string, CohortRow>();
  for (const c of reference) {
    if (c.model_version !== referenceVersion) continue;
    const cur = champ.get(c.match_id);
    if (!cur || ms(c.created_at) < ms(cur.created_at)) champ.set(c.match_id, c);
  }
  const first = new Map<string, CohortRow>();
  for (const r of [...cohort].sort((a, b) => ms(a.created_at) - ms(b.created_at) || a.model_version.localeCompare(b.model_version))) {
    const key = `${groupOf(r.model_version)}\u0000${r.match_id}`;
    if (first.has(key)) { bump("duplicada"); continue; }
    first.set(key, r);
  }
  const out: CohortPair[] = [];
  for (const r of first.values()) {
    const c = champ.get(r.match_id);
    if (!c) { bump("sem_referencia"); continue; }
    if (!settled(r) || !settled(c)) { bump("nao_liquidada"); continue; }
    const q = orientToRow(c, r);
    if (q === null) { bump("times_diferentes"); continue; }
    const k = Math.max(...[ms(r.settled_at), ms(c.settled_at)].filter(Number.isFinite), -Infinity);
    const known = Number.isFinite(k) ? new Date(k).toISOString() : "";
    out.push({ match_id: r.match_id, group: groupOf(r.model_version), version: r.model_version, p: prob(r.team1_prob)!, y: r.team1_won ? 1 : 0, q, known });
  }
  const at = (p: CohortPair) => (p.known ? Date.parse(p.known) : Infinity);
  out.sort((a, b) => at(a) - at(b) || a.match_id.localeCompare(b.match_id) || a.group.localeCompare(b.group));
  return { pairs: out, excluded };
}

/** ML family records and the contextual shadow: paired with the champion Elo. */
export function pairWithChampion(cohort: readonly CohortRow[], champion: readonly CohortRow[], groupOf: (version: string) => string) {
  return pairWithReference(cohort, champion, groupOf, COHORT_CHAMPION);
}

/** Player-form shadow (pre-registered 2026-11-11): `lgbm-players-v1` against its own base, both post-fix. */
export const PLAYERS_SHADOW = { model: "lgbm-players-v1", base: "lgbm-players-v1/base" } as const;
export function pairPlayersWithBase(rows: readonly CohortRow[]) {
  const { kept } = postFixCohort(rows);
  return pairWithReference(kept.filter(r => r.model_version === PLAYERS_SHADOW.model), kept, v => v, PLAYERS_SHADOW.base);
}
