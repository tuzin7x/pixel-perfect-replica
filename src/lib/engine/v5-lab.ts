/**
 * 7x Bot V5 — shadow challenger (research only, never promoted by code).
 *
 * A ridge-regularised logistic layer on top of a map-level Elo. Every feature
 * is computed strictly as-of the match start: results only count once they
 * cleared the 24h embargo, schedule facts (kickoff, tournament, stage) are the
 * pre-game listing. Odds, market prices, rankings and rosters never enter —
 * the input type has no field for them and extra fields are ignored.
 *
 * Fallback: until enough embargoed rows exist, the coefficients stay at the
 * prior (pure map Elo); the ridge always pulls them back to that prior, so
 * thin data means "behave like Elo", never an invented signal.
 */
import { prepareMatches, seriesFromMap, V4_EMBARGO_MS, type Exclusion, type V4Match, type V4Raw, type V4Row } from "./ai-v4-lab";

export const V5_VERSION = "v5-shadow-2026-11-03";
const DAY = 86400_000;

export type V5Stage = "playoff" | "group" | "unknown";
export type V5Raw = V4Raw & { tournament_id?: string | null; stage?: string | null };
export type V5Match = V4Match & { tournament: string | null; stage: V5Stage };

/** Free-text provider stage → coarse phase. Unknown text stays unknown. */
export function stageKind(s: string | null | undefined): V5Stage {
  if (!s) return "unknown";
  const t = s.toLowerCase();
  if (/playoff|relegation|grand final|semi.?final|quarter.?final|knockout|elimination|decider/.test(t)) return "playoff";
  if (/group|gorup|regular|play-?in|swiss|league/.test(t)) return "group";
  return "unknown";
}

export function prepareV5(raw: readonly V5Raw[]): { matches: V5Match[]; excluded: Record<Exclusion, number> } {
  const meta = new Map<string, { tournament: string | null; stage: V5Stage }>();
  for (const r of raw) if (!meta.has(r.id)) meta.set(r.id, { tournament: r.tournament_id ?? null, stage: stageKind(r.stage) });
  const { matches, excluded } = prepareMatches(raw);
  return { matches: matches.map(m => ({ ...m, ...meta.get(m.id)! })), excluded };
}

/** Feature order of the coefficient vector (index 0 is the intercept). */
export const V5_FEATURES = ["intercept", "elo", "form", "event", "rest", "load", "playoffElo", "newTeamElo"] as const;
export type V5Missing = { form: boolean; event: boolean; rest: boolean; stage: boolean; newTeam: boolean };
export type V5FeatureRow = { id: string; at: number; format: V4Match["format"]; y: 0 | 1; nA: number; nB: number; x: number[]; missing: V5Missing };

export type V5Params = { kMap: number; formHalfLifeDays: number; lambda: number; refitDays: number; minTrain: number };
export const V5_DEFAULT: V5Params = { kMap: 12, formHalfLifeDays: 21, lambda: 10, refitDays: 7, minTrain: 300 };
/** Frozen config chosen on validation in the Etapa 10 study (hl30/λ30); used by the prospective shadow. */
export const V5_SHADOW_PARAMS: V5Params = { ...V5_DEFAULT, formHalfLifeDays: 30, lambda: 30 };
/** Prior = pure map Elo (coefficient 1 on its logit, everything else 0). */
export const V5_PRIOR = [0, 1, 0, 0, 0, 0, 0, 0];
const NEW_TEAM_SERIES = 5;

type TeamState = { r: number; n: number; res: { at: number; v: number }[]; ev: Map<string, { s: number; c: number }>; kick: number[] };
const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
const logit = (p: number) => Math.log(p / (1 - p));
const sig = (z: number) => 1 / (1 + Math.exp(-z));

/**
 * As-of features. Residuals are opponent-adjusted: map share won minus the
 * map Elo expectation at the time the result was applied.
 */
export function computeV5Features(ms: readonly V5Match[], p: Pick<V5Params, "kMap" | "formHalfLifeDays">, forecastOnly?: ReadonlySet<string>): V5FeatureRow[] {
  const teams = new Map<string, TeamState>();
  const get = (id: string) => {
    let t = teams.get(id);
    if (!t) { t = { r: 1500, n: 0, res: [], ev: new Map(), kick: [] }; teams.set(id, t); }
    return t;
  };
  const pending: V5Match[] = [];
  let i = 0;
  const out: V5FeatureRow[] = [];
  const hl = p.formHalfLifeDays * DAY;
  const form = (t: TeamState, now: number) => {
    if (!t.res.length) return null;
    let s = 0, w = 0;
    for (const r of t.res) { const k = 0.5 ** ((now - r.at) / hl); s += k * r.v; w += k; }
    return s / (w + 1); // shrink toward 0 with one pseudo-observation
  };
  const lastKick = (t: TeamState, now: number) => { const k = t.kick.filter(x => x < now); return k.length ? Math.max(...k) : null; };
  const load = (t: TeamState, now: number) => t.kick.filter(x => x < now && x > now - 3 * DAY).length;

  for (const m of ms) {
    while (i < pending.length && pending[i]!.at + V4_EMBARGO_MS <= m.at) {
      const x = pending[i++]!;
      const a = get(x.a), b = get(x.b);
      const pa = 1 / (1 + 10 ** ((b.r - a.r) / 400));
      const maps = x.sa + x.sb;
      const d = p.kMap * (x.sa - maps * pa);
      a.r += d; b.r -= d;
      const resA = x.sa / maps - pa;
      a.res.push({ at: x.at, v: resA }); b.res.push({ at: x.at, v: -resA });
      if (x.tournament) for (const [t, v] of [[a, resA], [b, -resA]] as const) {
        const e = t.ev.get(x.tournament) ?? { s: 0, c: 0 }; e.s += v; e.c++; t.ev.set(x.tournament, e);
      }
      a.n++; b.n++;
    }
    const a = get(m.a), b = get(m.b);
    const pMap = 1 / (1 + 10 ** ((b.r - a.r) / 400));
    const elo = logit(clampP(seriesFromMap(pMap, m.format)));
    const fA = form(a, m.at), fB = form(b, m.at);
    const eA = m.tournament ? a.ev.get(m.tournament) : undefined, eB = m.tournament ? b.ev.get(m.tournament) : undefined;
    const lA = lastKick(a, m.at), lB = lastKick(b, m.at);
    const restMissing = lA === null || lB === null;
    const rest = restMissing ? 0 : Math.log1p(Math.min(30, (m.at - lA!) / DAY)) - Math.log1p(Math.min(30, (m.at - lB!) / DAY));
    const newTeam = Math.min(a.n, b.n) < NEW_TEAM_SERIES;
    const x = [
      1, elo,
      (fA ?? 0) - (fB ?? 0),
      (eA ? eA.s / (eA.c + 2) : 0) - (eB ? eB.s / (eB.c + 2) : 0),
      rest,
      load(a, m.at) - load(b, m.at),
      m.stage === "playoff" ? elo : 0,
      newTeam ? elo : 0,
    ];
    out.push({
      id: m.id, at: m.at, format: m.format, y: m.sa > m.sb ? 1 : 0, nA: a.n, nB: b.n, x,
      missing: { form: fA === null || fB === null, event: !eA && !eB, rest: restMissing, stage: m.stage === "unknown", newTeam },
    });
    a.kick.push(m.at); b.kick.push(m.at);
    if (!forecastOnly?.has(m.id)) pending.push(m);
  }
  return out;
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r]![c]! / d;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => (Math.abs(r[i]!) < 1e-12 ? 0 : r[n]! / r[i]!));
}

/** Ridge logistic regression toward `prior`, Newton steps. Deterministic. */
export function fitRidgeLogistic(X: readonly number[][], y: readonly number[], prior: readonly number[], lambda: number, iters = 30): number[] {
  const d = prior.length;
  const pen = prior.map((_, j) => (j === 0 ? lambda * 0.1 : lambda));
  let beta = [...prior];
  for (let it = 0; it < iters; it++) {
    const g = beta.map((bj, j) => pen[j]! * (bj - prior[j]!));
    const H = prior.map((_, j) => prior.map((__, k) => (j === k ? pen[j]! : 0)));
    for (let r = 0; r < X.length; r++) {
      const x = X[r]!;
      let z = 0; for (let j = 0; j < d; j++) z += beta[j]! * x[j]!;
      const q = sig(z), w = Math.max(1e-6, q * (1 - q)), e = q - y[r]!;
      for (let j = 0; j < d; j++) { g[j]! += e * x[j]!; for (let k = j; k < d; k++) H[j]![k]! += w * x[j]! * x[k]!; }
    }
    for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) H[j]![k] = H[k]![j]!;
    const step = solve(H, g);
    let maxStep = 0;
    beta = beta.map((bj, j) => { maxStep = Math.max(maxStep, Math.abs(step[j]!)); return bj - step[j]!; });
    if (maxStep < 1e-8) break;
  }
  return beta;
}

export type V5Row = V4Row & { missing: V5Missing; fitted: boolean; x: number[] };
export type V5Walk = { rows: V5Row[]; refits: { at: number; n: number; beta: number[] }[] };

/**
 * Strict walk-forward. Coefficients are refit every `refitDays` on rows whose
 * result had cleared the embargo at refit time; until `minTrain` such rows
 * exist the prior (pure map Elo) is used and the row is flagged `fitted:false`.
 */
export function walkV5(ms: readonly V5Match[], p: V5Params = V5_DEFAULT, opts: { fixedPrior?: boolean; forecastOnly?: ReadonlySet<string> } = {}): V5Walk {
  const f = computeV5Features(ms, p, opts.forecastOnly);
  let beta = [...V5_PRIOR], fitted = false, nextRefit = -Infinity;
  const refits: V5Walk["refits"] = [];
  const rows: V5Row[] = [];
  for (const r of f) {
    if (!opts.fixedPrior && r.at >= nextRefit) {
      const train = f.filter(t => t.at + V4_EMBARGO_MS <= r.at && !opts.forecastOnly?.has(t.id));
      if (train.length >= p.minTrain) {
        beta = fitRidgeLogistic(train.map(t => t.x), train.map(t => t.y), V5_PRIOR, p.lambda);
        fitted = true;
        refits.push({ at: r.at, n: train.length, beta });
      }
      nextRefit = r.at + p.refitDays * DAY;
    }
    let z = 0; for (let j = 0; j < beta.length; j++) z += beta[j]! * r.x[j]!;
    rows.push({ id: r.id, at: r.at, format: r.format, p: clampP(sig(z)), y: r.y, nA: r.nA, nB: r.nB, missing: r.missing, fitted, x: r.x });
  }
  return { rows, refits };
}

/** Compact, honest low-confidence reasons for one V5 row (pt-BR). */
export function v5LowConfidenceReasons(r: Pick<V5Row, "p" | "format" | "missing" | "fitted" | "nA" | "nB">): string[] {
  const out: string[] = [];
  if (!r.fitted) out.push("coeficientes ainda no prior (Elo puro): amostra de treino insuficiente");
  if (r.missing.newTeam) out.push(`equipe com menos de ${NEW_TEAM_SERIES} séries confirmadas`);
  if (r.missing.form) out.push("sem forma recente em uma das equipes");
  if (r.missing.rest) out.push("descanso desconhecido (sem jogo anterior registrado)");
  if (r.missing.stage) out.push("fase do campeonato não informada");
  if (r.format === "BO5") out.push("BO5: amostra histórica escassa, sem parâmetro próprio");
  if (Math.abs(r.p - 0.5) < 0.05) out.push("probabilidade próxima de 50%: praticamente moeda");
  return out;
}

/**
 * Descriptive tournament-progression check on any walk-forward rows: mean
 * residual (result − pre-game probability) by the team's n-th series inside
 * the same event. Normal-approx 95% CI; rows are not independent, so it is a
 * hypothesis screen, never a rule.
 */
export function eventProgression(ms: readonly V5Match[], rows: readonly V4Row[], minN = 30) {
  const pById = new Map(rows.map(r => [r.id, r]));
  const idx = new Map<string, number>();
  const acc = new Map<string, { s: number; s2: number; n: number }>();
  for (const m of ms) {
    const r = pById.get(m.id);
    if (!m.tournament) continue;
    for (const [team, res] of [[m.a, r ? r.y - r.p : null], [m.b, r ? r.p - r.y : null]] as const) {
      const k = `${m.tournament}:${team}`; const n = (idx.get(k) ?? 0) + 1; idx.set(k, n);
      if (res === null) continue;
      const b = n >= 4 ? "4+" : String(n);
      const e = acc.get(b) ?? { s: 0, s2: 0, n: 0 }; e.s += res; e.s2 += res * res; e.n++; acc.set(b, e);
    }
  }
  return ["1", "2", "3", "4+"].map(bucket => {
    const e = acc.get(bucket) ?? { s: 0, s2: 0, n: 0 };
    const mean = e.n ? e.s / e.n : null;
    const sd = e.n > 1 ? Math.sqrt(Math.max(0, (e.s2 - e.n * mean! * mean!) / (e.n - 1))) : null;
    const half = sd !== null ? 1.96 * sd / Math.sqrt(e.n) : null;
    return {
      seriesInEvent: bucket, n: e.n, meanResidual: mean,
      ci95: half === null ? null : { lower: mean! - half, upper: mean! + half },
      status: e.n < minN ? "inconclusivo (amostra)" : half !== null && (mean! - half > 0 || mean! + half < 0) ? "sinal descritivo (não confirmado)" : "sem efeito detectável",
    };
  });
}

/**
 * Market diagnostic, computed AFTER predictions and never fed back: buckets by
 * the decimal odd recorded pre-game for the picked team.
 */
export function oddsBucketDiagnostic(items: readonly { odd: number; modelP: number; won: boolean }[], minN = 30) {
  const buckets = [{ k: "< 1,50", lo: 1, hi: 1.5 }, { k: "1,50–2,50", lo: 1.5, hi: 2.5 }, { k: "≥ 2,50", lo: 2.5, hi: Infinity }];
  return buckets.map(b => {
    const s = items.filter(i => i.odd >= b.lo && i.odd < b.hi);
    const n = s.length;
    return {
      bucket: b.k, n,
      impliedMean: n ? s.reduce((x, i) => x + 1 / i.odd, 0) / n : null,
      modelMean: n ? s.reduce((x, i) => x + i.modelP, 0) / n : null,
      observed: n ? s.filter(i => i.won).length / n : null,
      status: n < minN ? "inconclusivo (amostra)" : "descritivo",
    };
  });
}
