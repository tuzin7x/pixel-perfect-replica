/**
 * Server side of the ML platform (called only by the OIDC-authenticated
 * GitHub Actions workflow .github/workflows/cs2-ml.yml):
 * - dataset: finished history, upcoming fixtures, VRS archive, active versions,
 *   already-recorded and settled shadow forecasts (no odds anywhere);
 * - register: training report + challenger versions (immutable registry rows);
 * - predictions: prospective forecasts into the append-only shadow_forecasts
 *   (its trigger rejects post-kickoff or inconsistent rows);
 * - evaluate: champion/challenger decisions taken by the prospective rule.
 */
import { sha256Hex, SHADOW_CHAMPION } from "@/lib/engine/shadow-forecast";
import { RESEARCH_SHADOW_VERSIONS } from "@/lib/engine/research-shadows";
import { teamKey, liquipediaTeamKey } from "@/lib/team-key";
import { mlRevOf } from "@/lib/engine/ml-pick";

type Db = any;
const VERSION_RE = /^[a-z0-9][a-z0-9._/-]{2,80}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const MAX_CHALLENGERS_PER_FAMILY = 2;

/** Pages a query that MUST be ordered by a unique key (ties at a page edge would skip or
 * repeat rows; quant review round 6). With `strict`, hitting the cap throws instead of
 * silently dropping the newest rows. */
async function pageAll(q: () => any, max = 40_000, strict = false) {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error("Falha ao montar o dataset de ML.");
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
  if (strict) throw new Error(`Dataset de ML acima do teto de ${max} linhas; aumente o teto antes de avaliar.`);
  return out;
}

/** Version shown on the site and used for "ml" picks: the champion, else the
 * NEWEST LightGBM challenger (ties: version string). Owner-approved 2026-11-09
 * after the agents' review: choosing by retrospective test log loss reused the
 * test window across daily retrains and inflated it; recency is outcome-blind. */
/** Pre-registered display family (quant review 2026-11-09, policy p5): the ML tier only ever
 * reads this family until a champion exists, so a day without a registered version cannot
 * switch families and reopen extra chances to cross 60% (the ML tier then abstains). */
export const ML_DISPLAY_FAMILY = "lgbm_v2";

/** Policy p7 (pre-registered 2026-11-09): without a champion, only challengers of the NEWEST
 * pipeline revision are eligible (the revision of the newest challenger that has a
 * `params.rev`); a challenger without a rev is never shown, so the ML tier abstains rather than
 * pick from a version the family record (`version_current`) excludes. The champion stays first. */
export function mlDisplayVersion(vs: { version: string; family: string; status: string; created_at?: string | null; metrics?: any; params?: any }[]): string | null {
  const champ = vs.find(v => v.status === "champion");
  if (champ) return champ.version;
  const newest = (xs: typeof vs) => [...xs].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) || b.version.localeCompare(a.version))[0];
  const withRev = vs.filter(v => v.status === "challenger" && v.family === ML_DISPLAY_FAMILY && mlRevOf(v) !== null);
  const rev = mlRevOf(newest(withRev));
  return newest(withRev.filter(v => mlRevOf(v) === rev))?.version ?? null;
}

export async function mlActiveVersions(db: Db) {
  const { data, error } = await db.from("ml_model_versions").select("version,family,status,params,metrics,created_at")
    .in("status", ["challenger", "champion"]).order("created_at", { ascending: false });
  if (error) throw new Error("Registro de modelos indisponível.");
  return (data ?? []).map((v: any) => ({ version: v.version, family: v.family, status: v.status, params: v.params ?? {}, metrics: v.metrics ?? {}, created_at: v.created_at }));
}

/** Research read of the map results (walk-forward on the owner's runner, 2026-11-11): the whole
 * history collected by the Liquipedia backfill instead of the last 200 days of the daily jobs. */
export const ML_MAP_HISTORY_SINCE = "2024-08-01T00:00:00Z";
export async function mlDataset(db: Db, now = Date.now(), opts: { mapHistory?: boolean; finishedMax?: number } = {}) {
  // Keyset pages (perf review 2026-11-09). The WHOLE finished history since the fixed warm-up start, or
  // an error (incident 2026-11-14): the old ascending read capped at 40 000 rows kept the oldest rows
  // once the backfill grew the table, and the runner forecast with months-old form.
  const { pageAllByKickoff, pageByColumn, FINISHED_HISTORY_SINCE, FINISHED_HISTORY_MAX } = await import("@/lib/kickoff-pages");
  const finished = await pageAllByKickoff(() => db.from("matches")
    .select("id,scheduled_at,format,team1_id,team2_id,team1_score,team2_score,tournament:tournaments(tier)")
    .eq("status", "finished").gte("scheduled_at", FINISHED_HISTORY_SINCE), opts.finishedMax ?? FINISHED_HISTORY_MAX);
  const teams = await pageAll(() => db.from("teams").select("id,name").order("id", { ascending: true }), 20_000);
  // known_at = when we fetched it (point-in-time of prospective forecasts, re-audit item 18).
  const vrs = await pageAll(() => db.from("valve_ranking_entries").select("published_on,position,team_key,roster,known_at:fetched_at")
    .order("published_on", { ascending: true }).order("position", { ascending: true }).order("team_key", { ascending: true }));
  // Keyset on (played_at, id): same rows and order as the old OFFSET loop (cap 40 000).
  const mapRows = await pageByColumn(() => db.from("liquipedia_map_results").select("id,played_at,team1_name,team2_name,map_name,score1,score2,fetched_at")
    .gte("played_at", opts.mapHistory ? ML_MAP_HISTORY_SINCE : new Date(now - 200 * 86400_000).toISOString()),
    { column: "played_at", ascending: true, max: opts.mapHistory ? 200_000 : 40_000 }).catch(() => []);
  const { loadLiquipediaKeyOf } = await import("@/lib/team-identity.server");
  const lpKey = await loadLiquipediaKeyOf(db);
  const maps = mapRows.map((r: any) => ({ played_at: r.played_at, map_name: r.map_name, score1: r.score1, score2: r.score2,
    key1: lpKey(r.team1_name), key2: lpKey(r.team2_name), known_at: r.fetched_at ?? null }));
  const { up, versions, recorded, mlVersions } = await datasetVersionParts(db, now);
  const vnames = versions.map((v: any) => v.version);
  const settledNames = [...new Set<string>([SHADOW_CHAMPION, ...vnames, ...mlVersions.map((v: any) => v.version)])];
  const settled = await pageAll(() => db.from("shadow_forecasts").select("match_id,model_version,team1_id,team2_id,team1_prob,team1_won,created_at,settled_at")
    .in("model_version", settledNames).eq("outcome", "settled").order("created_at", { ascending: true }).order("id", { ascending: true }), 40_000, true);
  // EVALUATION ONLY (quant review 2026-11-09): no-margin closing price per settled fixture, for
  // evaluate's vsMarket report; the ML CLI drops it before train/predict (odds independence).
  // The SAME close as the members' banner and /modelos (`engine/market-close.ts`, quant review
  // round 2): the last tradeable polymarket_odds_ticks row before the REAL start (<= 30 min, both
  // sides bid/ask with spread <= 0,10, de-vigged); only without such a tick, the T-30
  // market_kickoff_snapshots row, labelled `source: "snapshot_t30"`. The paper ledger closes on the
  // picked side's mid of the last tick in the same 30-min window; the frozen market-correction study
  // (scripts/research/market-correction-study.ts) used the last tick OR snapshot within 6h, so its
  // numbers are not exactly this close.
  // A failed close read must never block train/predict (it is evaluation only): vsMarket is then
  // empty and the reason travels in `marketCloseError`.
  const { loadMarketCloses } = await import("@/lib/market-close.server");
  const marketClose: Record<string, { team1_id: string; team2_id: string; p1: number; source: string }> = {};
  let marketCloseError: string | null = null;
  try {
    const closes = await loadMarketCloses(db, settled.map((r: any) => r.match_id));
    for (const [id, c] of closes) marketClose[id] = { team1_id: c.team1_id, team2_id: c.team2_id, p1: c.p1, source: c.source };
  } catch (e) {
    marketCloseError = e instanceof Error ? e.message.slice(0, 200) : "falha ao ler o fechamento";
  }
  return { generatedAt: new Date(now).toISOString(), finished: finished.map(flat), upcoming: up.map(flat), vrs,
    teamKeys: Object.fromEntries(teams.map((t: any) => [t.id, teamKey(t.name)])), maps, versions, recorded, mlVersions,
    referenceVersion: SHADOW_CHAMPION, settled: settled.map((s: any) => ({ ...s, team1_prob: Number(s.team1_prob) })), marketClose, marketCloseError };
}

const flat = (r: any) => ({ ...r, tier: r.tournament?.tier ?? null, tournament: undefined });

/** The dataset parts a register or evaluate can change within one workflow run. */
async function datasetVersionParts(db: Db, now: number) {
  const { data: upRows, error: upErr } = await db.from("matches")
    .select("id,status,scheduled_at,fetched_at,format,team1_id,team2_id,tournament:tournaments(tier)")
    .in("status", ["upcoming", "postponed"]).not("team1_id", "is", null).not("team2_id", "is", null)
    .gt("scheduled_at", new Date(now + 60_000).toISOString()).lte("scheduled_at", new Date(now + 26 * 3600_000).toISOString()).limit(500);
  if (upErr) throw new Error("Falha ao listar próximas partidas.");
  // Audit F07/Z0: a confirmed reschedule is forecast like an upcoming fixture (engine/reschedule.ts);
  // status/fetched_at stay on the server (the runner only needs ids, time, format and tier).
  const { forecastableStatus } = await import("@/lib/engine/reschedule");
  const up = (upRows ?? []).filter((m: any) => forecastableStatus(m, now))
    .map(({ status: _s, fetched_at: _f, ...m }: any) => m);
  const versions = await mlActiveVersions(db);
  const vnames = versions.map((v: any) => v.version);
  const recorded = vnames.length && up?.length ? (await db.from("shadow_forecasts").select("match_id,model_version")
    .in("model_version", [...vnames, ...RESEARCH_SHADOW_VERSIONS]).in("match_id", up.map((m: any) => m.id))).data ?? [] : [];
  // Every ML version ever registered (retired ones included): the family
  // record spans the daily version rotation (evaluate's family rule).
  // params: the family record keeps only versions of the current PIPELINE_REV (evaluate filters by params.rev).
  const { data: registry } = await db.from("ml_model_versions").select("version,family,status,params,created_at")
    .order("created_at", { ascending: true }).limit(2000);
  const mlVersions = (registry ?? []).filter((v: any) => VERSION_RE.test(String(v.version)));
  return { up: (up ?? []) as any[], versions, recorded, mlVersions };
}

/**
 * Light dataset refresh (DB incident 2026-11-09): the workflow read the full
 * dataset 2x per predict run and 3x per train run, minutes apart. Between its
 * stages only the version registry/status (register, evaluate) and the clock
 * move, so it now reads the full dataset once and merges this refresh
 * (`jq -s '.[0] + .[1]'`) before evaluate/predict. Same keys and shapes as
 * `mlDataset`; the finished history is the one read at the start of the run.
 */
export async function mlDatasetVersions(db: Db, now = Date.now()) {
  const { up, versions, recorded, mlVersions } = await datasetVersionParts(db, now);
  return { generatedAt: new Date(now).toISOString(), upcoming: up.map(flat), versions, recorded, mlVersions };
}

export async function mlLogRun(db: Db, kind: string, status: string, details: unknown, meta: { codeSha?: string; runId?: string; error?: string } = {}) {
  await db.from("ml_runs").insert({ kind, status, finished_at: new Date().toISOString(), details,
    code_sha: meta.codeSha && SHA_RE.test(meta.codeSha) ? meta.codeSha : null,
    github_run_id: meta.runId && /^\d{1,20}$/.test(meta.runId) ? meta.runId : null, error_message: meta.error?.slice(0, 500) ?? null });
}

export async function mlRegister(db: Db, body: any) {
  const codeSha = String(body?.codeSha ?? "");
  if (!SHA_RE.test(codeSha) || !Array.isArray(body?.candidates) || !body?.report) throw new Error("Relatório de treino inválido.");
  const registered: string[] = [];
  for (const c of body.candidates.slice(0, 6)) {
    if (!c?.eligible || !VERSION_RE.test(String(c.version)) || !["logreg", "lgbm", "logreg_v2", "lgbm_v2"].includes(c.family)) continue;
    const { error } = await db.from("ml_model_versions").insert({ version: c.version, family: c.family, status: "challenger",
      trained_at: new Date().toISOString(), code_sha: codeSha, data_hash: String(body.dataHash ?? "").slice(0, 64) || "unknown",
      data_cutoff_at: body.dataCutoffAt, feature_names: body.featureNames ?? [], params: c.params ?? {}, metrics: c.metrics ?? {},
      report: { calibration: c.calibration ?? null, training: body.report } });
    if (!error) registered.push(c.version);
    else if (error.code !== "23505") throw new Error("Falha ao registrar versão de modelo.");
  }
  // Keep the newest challengers of each family; older ones retire (never deleted).
  const { data: chall } = await db.from("ml_model_versions").select("version,family,created_at").eq("status", "challenger").order("created_at", { ascending: false });
  const count: Record<string, number> = {};
  for (const v of chall ?? []) {
    count[v.family] = (count[v.family] ?? 0) + 1;
    if ((count[v.family] ?? 0) > MAX_CHALLENGERS_PER_FAMILY)
      await db.from("ml_model_versions").update({ status: "retired", status_reason: "substituído por versão mais nova da mesma família" }).eq("version", v.version);
  }
  return { registered };
}

/** Audit A2: the runner's forecast is recorded only for the identity it was computed for. */
async function snapshotRow(r: any, m: any, now: number): Promise<{ ok: false; reason: string } | { ok: true; p: number; snapshot: any; swapped: boolean }> {
  const { readSnapshot, mlSnapshotDecision } = await import("@/lib/engine/ml-snapshot");
  const snap = readSnapshot(r);
  const d = mlSnapshotDecision(snap, m, Number(r.team1_prob), String(r.data_cutoff_at), now);
  if (!d.ok) return d;
  return { ok: true, p: Math.round(d.team1Prob * 1e6) / 1e6, snapshot: { ...snap, team1_prob: r.team1_prob }, swapped: d.swapped };
}

/** Re-audit F02 / item 18 (2026-11-14): the run a forecast came from (inference-time history digest,
 * code and GitHub run), stored with every recorded row so it can be tied to the exact data and code. */
export type MlRunRef = { dataHash: string | null; codeSha: string | null; runId: string | null; source?: "7x-vps" };
export function mlRunRef(body: any): MlRunRef {
  return {
    dataHash: typeof body?.dataHash === "string" && /^[0-9a-f]{8,64}$/i.test(body.dataHash) ? body.dataHash.toLowerCase() : null,
    codeSha: typeof body?.codeSha === "string" && SHA_RE.test(body.codeSha) ? body.codeSha : null,
    runId: typeof body?.runId === "string" && /^\d{1,20}$/.test(body.runId) ? body.runId : null,
  };
}
const NO_RUN: MlRunRef = { dataHash: null, codeSha: null, runId: null };

export async function mlRecordPredictions(db: Db, rows: any[], run: MlRunRef = NO_RUN) {
  if (!Array.isArray(rows)) throw new Error("Previsões inválidas.");
  const versions = new Map<string, string>((await mlActiveVersions(db)).map((v: any) => [v.version, v.status]));
  const ok = rows.slice(0, 2000).filter(r => versions.has(r?.model_version) && typeof r?.match_id === "string" &&
    Number.isFinite(r?.team1_prob) && r.team1_prob > 0 && r.team1_prob < 1 && Number.isFinite(Date.parse(r?.data_cutoff_at)));
  if (!ok.length) return { recorded: 0, rejected: rows.length };
  const ids = [...new Set(ok.map(r => r.match_id))];
  const { data: ms, error } = await db.from("matches").select("id,team1_id,team2_id,format,scheduled_at").in("id", ids);
  if (error) throw new Error("Falha ao conferir partidas.");
  const byId = new Map((ms ?? []).map((m: any) => [m.id, m]));
  let recorded = 0, rejected = rows.length - ok.length;
  const reasons: Record<string, number> = {};
  const strong: { matchId: string; p: number; m: any }[] = [];
  const all = await mlActiveVersions(db);
  const display = mlDisplayVersion(all);
  for (const r of ok) {
    const m: any = byId.get(r.match_id);
    if (!m || !m.team1_id || !m.team2_id || !/^bo[135]$/i.test(m.format ?? "")) { rejected++; continue; }
    const sr = await snapshotRow(r, m, Date.now());
    if (!sr.ok) { rejected++; reasons[sr.reason] = (reasons[sr.reason] ?? 0) + 1; continue; }
    const p = sr.p;
    const features = r.features && typeof r.features === "object" ? r.features : {};
    const row = { match_id: m.id, model_version: r.model_version, model_role: versions.get(r.model_version) === "champion" ? "champion" : "challenger",
      team1_id: m.team1_id, team2_id: m.team2_id, format: m.format.toUpperCase(), scheduled_at: m.scheduled_at,
      data_cutoff_at: r.data_cutoff_at, team1_prob: p, chosen_team_id: p > 0.5 ? m.team1_id : p < 0.5 ? m.team2_id : null,
      feature_hash: await sha256Hex(JSON.stringify({ v: r.model_version, m: m.id, f: features, p, snapshot: sr.snapshot, data: run.dataHash })),
      coverage: {}, inputs: { features, oddsUsed: false, source: run.source ?? "github-actions-ml", snapshot: sr.snapshot, oriented: sr.swapped, run } };
    const { data, error: insErr } = await db.from("shadow_forecasts").upsert([row], { onConflict: "match_id,model_version", ignoreDuplicates: true }).select("id");
    if (insErr) rejected++; else {
      recorded += (data ?? []).length;
      if ((data ?? []).length && r.model_version === display && Math.max(p, 1 - p) >= 0.7) strong.push({ matchId: m.id, p, m });
    }
  }
  if (strong.length) {
    const ids = [...new Set(strong.flatMap(x => [x.m.team1_id, x.m.team2_id]))];
    const { data: tn } = await db.from("teams").select("id,name").in("id", ids);
    const nm = new Map((tn ?? []).map((t: any) => [t.id, t.name]));
    const { notifyStrongPicks } = await import("@/lib/strong-pick-notifications.server");
    await notifyStrongPicks(db, strong.map(x => {
      const one = x.p >= 0.5;
      return { kind: "ml" as const, matchId: x.matchId, team: String(nm.get(one ? x.m.team1_id : x.m.team2_id) ?? "Equipe"),
        opponent: String(nm.get(one ? x.m.team2_id : x.m.team1_id) ?? "Equipe"), percent: Math.round((one ? x.p : 1 - x.p) * 1000) / 10 };
    }));
  }
  return { recorded, rejected, rejectedByReason: reasons };
}

/** Research shadows recorded by the owner's runner: LightGBM v1 + player form and its paired base
 * trained on the same data at the same moment (pre-registered 2026-11-11), and the two variants of the
 * Contextual/Critical/Final hypothesis that passed its pre-registered test (re-audit item 20, 2026-11-14;
 * docs/research/contextual-critic-preregistro.md). Fixed names, not ML versions: they are outside the
 * family record, the promotion gate and the ML pick (which read only registered versions). Same insert
 * as the ML forecasts (identity and 24 h embargo checks); the trigger refuses a row after kickoff. */
export { RESEARCH_SHADOW_VERSIONS } from "@/lib/engine/research-shadows";
const researchSource = (version: string, source: "7x-vps" | "github-actions-ml") =>
  source + (version.startsWith("contextual-critic-v1/") ? "-contextual" : "-players");
export async function mlRecordResearchForecasts(db: Db, rows: any[], run: MlRunRef = NO_RUN) {
  if (!Array.isArray(rows)) throw new Error("Previsões inválidas.");
  const ok = rows.slice(0, 400).filter(r => (RESEARCH_SHADOW_VERSIONS as readonly string[]).includes(r?.model_version) && typeof r?.match_id === "string" &&
    Number.isFinite(r?.team1_prob) && r.team1_prob > 0 && r.team1_prob < 1 && Number.isFinite(Date.parse(r?.data_cutoff_at)));
  if (!ok.length) return { recorded: 0, rejected: rows.length };
  const { data: ms, error } = await db.from("matches").select("id,team1_id,team2_id,format,scheduled_at").in("id", [...new Set(ok.map(r => r.match_id))]);
  if (error) throw new Error("Falha ao conferir partidas.");
  const byId = new Map((ms ?? []).map((m: any) => [m.id, m]));
  const reasons: Record<string, number> = {};
  let recorded = 0, rejected = rows.length - ok.length;
  for (const r of ok) {
    const m: any = byId.get(r.match_id);
    if (!m || !m.team1_id || !m.team2_id || !/^bo[135]$/i.test(m.format ?? "")) { rejected++; continue; }
    const sr = await snapshotRow(r, m, Date.now());
    if (!sr.ok) { rejected++; reasons[sr.reason] = (reasons[sr.reason] ?? 0) + 1; continue; }
    const p = sr.p;
    const features = r.features && typeof r.features === "object" ? r.features : {};
    const row = { match_id: m.id, model_version: r.model_version, model_role: "challenger",
      team1_id: m.team1_id, team2_id: m.team2_id, format: m.format.toUpperCase(), scheduled_at: m.scheduled_at,
      data_cutoff_at: r.data_cutoff_at, team1_prob: p, chosen_team_id: p > 0.5 ? m.team1_id : p < 0.5 ? m.team2_id : null,
      feature_hash: await sha256Hex(JSON.stringify({ v: r.model_version, m: m.id, f: features, p, snapshot: sr.snapshot, data: run.dataHash })),
      coverage: {}, inputs: { features, oddsUsed: false, source: researchSource(r.model_version, run.source ?? "github-actions-ml"), snapshot: sr.snapshot, oriented: sr.swapped, run } };
    const { data, error: insErr } = await db.from("shadow_forecasts").upsert([row], { onConflict: "match_id,model_version", ignoreDuplicates: true }).select("id");
    if (insErr) rejected++; else recorded += (data ?? []).length;
  }
  return { recorded, rejected, rejectedByReason: reasons };
}

/** Pre-registered promotion rule (2026-11-09, quant review round 6): decided only at the
 * chronological checkpoints 150/300/450 paired fixtures, with the one-sided bootstrap bound
 * at alpha 0.025 / (4 families x 3 checkpoints) below zero, on >= PROMOTION_MIN_B resamples
 * (quant review round 2: with 2 000 resamples only ~1 draw lay beyond the 0,05% quantile).
 * Mirrors `family_gate` in Python. */
export const PROMOTION_LOOKS = [150, 300, 450] as const;
export const PROMOTION_ALPHA = 0.025 / (4 * PROMOTION_LOOKS.length);
export const PROMOTION_MIN_B = 20_000;
export function promotionGatePassed(g: any): boolean {
  return !!g && (PROMOTION_LOOKS as readonly number[]).includes(Number(g.look)) && Number(g.n) === Number(g.look)
    && Number(g.hiAdj) < 0 && Math.abs(Number(g.alpha ?? PROMOTION_ALPHA) - PROMOTION_ALPHA) < 1e-12
    && Number(g.B) >= PROMOTION_MIN_B;
}

/** Server-side re-check of a family promotion (pure, tested): the family's record (only
 * forecasts of the current pipeline revision, `gate.rev`) passed `promotionGatePassed`, the
 * target is an active challenger of that family trained under the same revision, and there is
 * no champion yet (a champion is never swapped automatically). */
export function familyPromotionAllowed(d: any, familySummary: any,
  active: { version: string; family: string; status: string; params?: any }[]): boolean {
  const gate = familySummary?.[String(d?.family)]?.gate;
  if (d?.to !== "champion" || !promotionGatePassed(gate)) return false;
  if (typeof gate.rev !== "string" || !gate.rev) return false;
  const target = active.find(r => r.version === d.version);
  return !!target && target.status === "challenger" && target.family === d.family && target.params?.rev === gate.rev
    && !active.some(r => r.status === "champion");
}

export type MlDecisionPlan = { action: "family_champion" | "rollback" | "ignore"; reason: string };

/** Pure planner of one evaluate decision (quant review round 2): ONLY a family record can promote
 * (per-version promotion is off: with daily rotation it was a second, uncorrected look, and it
 * retired the sitting champion first); a version decision can only roll back a champion that is
 * significantly worse than the reference. */
export function planMlDecision(d: any, summary: any, familySummary: any,
  active: { version: string; family: string; status: string; params?: any }[]): MlDecisionPlan {
  if (!VERSION_RE.test(String(d?.version))) return { action: "ignore", reason: "versão inválida" };
  if (d.family !== undefined) {
    return familyPromotionAllowed(d, familySummary, active) ? { action: "family_champion", reason: "família passou" }
      : { action: "ignore", reason: "família não passou na regra" };
  }
  if (d.to === "champion") return { action: "ignore", reason: "promoção por versão desligada: só a família promove" };
  const s = summary?.[d.version]?.vsReference;
  const target = active.find(r => r.version === d.version);
  if (d.to === "retired" && s && Number(s.n) >= 100 && Number(s.lo95) > 0 && target?.status === "champion")
    return { action: "rollback", reason: "campeão pior que a referência" };
  return { action: "ignore", reason: "sem regra aplicável" };
}

/** Apply prospective decisions, re-checking the rule server-side. Production
 * picks keep the registered Elo until an ML champion is wired in (documented). */
export async function mlApplyDecisions(db: Db, body: any) {
  const applied: string[] = [];
  const summary = body?.summary ?? {};
  const familySummary = body?.familySummary ?? {};
  for (const d of Array.isArray(body?.decisions) ? body.decisions.slice(0, 10) : []) {
    const { data: rows, error } = await db.from("ml_model_versions").select("version,family,status,params").in("status", ["challenger", "champion"]);
    if (error) throw new Error("Registro de modelos indisponível.");
    const plan = planMlDecision(d, summary, familySummary, rows ?? []);
    if (plan.action === "family_champion") {
      const { error: upErr } = await db.from("ml_model_versions").update({ status: "champion", status_reason: String(d.reason).slice(0, 300) }).eq("version", d.version).eq("status", "challenger");
      if (!upErr) applied.push(`${d.version}→champion (família ${d.family})`);
    } else if (plan.action === "rollback") {
      const { error: upErr } = await db.from("ml_model_versions").update({ status: "retired", status_reason: String(d.reason).slice(0, 300) }).eq("version", d.version).eq("status", "champion");
      if (!upErr) applied.push(`${d.version}→retired (rollback)`);
    }
  }
  return { applied };
}
