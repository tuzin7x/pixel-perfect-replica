import { forecastableStatus } from "./reschedule";
/**
 * Prospective shadow forecasts: champion Elo vs challenger V5, both computed
 * from the SAME history snapshot strictly before the recording time. Pure
 * functions only; the server module persists, the DB trigger enforces timing.
 * Odds never enter these models (the input types have no field for them); the
 * one exception is the market reference `SHADOW_MARKET_CORRECTION_VERSION`,
 * built separately in market-correction-shadow.ts for the value track.
 */
import { walkV4, V4_BASELINE, pairedDelta, wilson, V4_EMBARGO_MS, prepareMatches, type V4Row, type V4Format, type V4Raw } from "./ai-v4-lab";
import { prepareV5, stageKind, walkV5, v5LowConfidenceReasons, V5_SHADOW_PARAMS, V5_VERSION, type V5Match, type V5Raw } from "./v5-lab";
import { pickSettlementDecision, type SettlementMatch } from "./settlement";
import { prepareV6, tierIndex, walkV6, V6_SERIES_DURATION_MS, V6_SHADOW_PARAMS, V6_VERSION, type V6Match, type V6Raw } from "./v6-lab";
import { walkV7, V7_VERSION, V7_SHADOW_PARAMS, type V7RosterEvent } from "./v7-lab";
import { voidReasonKey } from "./void-audit";

export const SHADOW_CHAMPION = "elo-series-v1/k24";
export const SHADOW_CHALLENGER = `${V5_VERSION}/hl30-l30`;
export const SHADOW_RECORD_WINDOW_MS = 24 * 3600_000;
/** Second challenger: V6 (tier prior + provisional K + fast availability), pre-declared params. */
export const SHADOW_V6 = `${V6_VERSION}/k16-t50-b1.5-dur`;
/** Audit A7: same V6 parameters, each result applied once in availability order (`queueFix`).
 * New shadow only; SHADOW_V6 and the consensus keep the pre-registered walk. */
export const SHADOW_V6_Q2 = "v6q2-tier-fast-2026-11-13/k16-t50-b1.5-dur";
/** Performance mission (2026-11-14): Q2 plus the prior of each team taken from its first event in time
 * (`priorFix`). Q2 is no longer recorded (its rows and scoreboard stay); Q3 starts from n = 0. */
export const SHADOW_V6_Q3 = "v6q3-tier-fast-2026-11-14/k16-t50-b1.5-dur";
/** Third challenger: production series Elo with once-per-edition roster shrink. */
export const SHADOW_V7 = `${V7_VERSION}/k24-shrink0.5`;
/** V6 is recorded closer to kickoff so same-event results from earlier in the day can count. */
export const SHADOW_V6_WINDOW_MS = 6 * 3600_000;
/** Data cutoff is set slightly in the past so an app/DB clock skew never trips `shadow_cutoff_in_future`. */
export const SHADOW_CLOCK_MARGIN_MS = 2 * 60_000;
/** Every challenger version ever recorded; each scoreboard ignores the others. */
/** Map-model challenger (engine/map-model.ts SHADOW_MAP; literal here to avoid an import cycle). */
export const SHADOW_MAP_VERSION = "map-v1/k20-km16-s8";
export const SHADOW_MAP_V2_VERSION = "map-v2/k20-km16-s8-mov1-uniform";
export const SHADOW_GLICKO_VERSION = "glicko-v1/c12-rd350";
export const SHADOW_ENSEMBLE_VERSION = "ensemble-v1/elo-glicko-ctx";
/** Audit A3: symmetric ensemble; shadow only (gate and fallback keep v1 until a promotion decision). */
export const SHADOW_ENSEMBLE_V2_VERSION = "ensemble-v2/sym-elo-glicko-ctx";
/** Market reference for the value track (engine/market-correction-shadow.ts): the no-margin
 * price at recording + a frozen correction β (0 today). The ONLY shadow row built from odds;
 * scored on the automatic paired boards, never promoted, never a pick or a vote. */
export const SHADOW_MARKET_CORRECTION_VERSION = "market-correction-v1/beta0";
export const SHADOW_CHALLENGERS = [SHADOW_CHALLENGER, SHADOW_V6, SHADOW_V6_Q2, SHADOW_V6_Q3, SHADOW_V7, SHADOW_MAP_VERSION, SHADOW_MAP_V2_VERSION, SHADOW_GLICKO_VERSION, SHADOW_ENSEMBLE_VERSION, SHADOW_ENSEMBLE_V2_VERSION, SHADOW_MARKET_CORRECTION_VERSION] as const;
/** Below this many settled pairs per segment, nothing is concluded. */
export const SHADOW_MIN_N = 30;

export type ShadowTarget = {
  id: string; status: string; scheduled_at: string | null; format: string | null;
  /** Last recheck by id; a postponed fixture is forecastable only as a confirmed reschedule. */
  fetched_at?: string | null;
  team1_id: string | null; team2_id: string | null; tournament_id?: string | null; stage?: string | null;
};

/** Eligible = forecastable (upcoming, or a CONFIRMED reschedule: `engine/reschedule.ts`), both
 * teams known and distinct, BO1/3/5, kickoff in (now, now+window].
 * History: on 2026-11-11 only the market reference shadow recorded `postponed` fixtures; on
 * 2026-11-14 (owner audit F07/Z0) every model also records a confirmed reschedule, because whole
 * tier-S events arrive `postponed` with an announced time and were never forecast (10/10 BLAST
 * Rivals fixtures, 11-13/11). `allowPostponed` keeps the market shadow's wider rule (any postponed
 * fixture with a known time). Mirror: guard_shadow_forecast (migration 0177). */
export function shadowEligible(t: ShadowTarget, now: number, windowMs = SHADOW_RECORD_WINDOW_MS, allowPostponed = false): boolean {
  if (!(forecastableStatus(t, now) || (allowPostponed && t.status === "postponed")) || !t.team1_id || !t.team2_id || t.team1_id === t.team2_id) return false;
  const f = (t.format ?? "").toUpperCase();
  if (f !== "BO1" && f !== "BO3" && f !== "BO5") return false;
  const at = t.scheduled_at ? Date.parse(t.scheduled_at) : NaN;
  return Number.isFinite(at) && at > now && at <= now + windowMs;
}

export type ShadowForecastDraft = {
  match_id: string; model_version: string; model_role: "champion" | "challenger";
  team1_id: string; team2_id: string; format: V4Format; scheduled_at: string;
  data_cutoff_at: string; team1_prob: number; chosen_team_id: string | null;
  hashInput: string; coverage: Record<string, unknown>; inputs: Record<string, unknown>;
};

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const side = (p: number, t: ShadowTarget) => (p > 0.5 ? t.team1_id! : p < 0.5 ? t.team2_id! : null);

/**
 * Builds both forecasts for every eligible target. History rows with a
 * kickoff at or after `now` are dropped (no future leakage); target results
 * are placeholders that are never applied (`forecastOnly`).
 */
export function buildShadowForecasts(history: readonly V5Raw[], targets: readonly ShadowTarget[], now: number): ShadowForecastDraft[] {
  // The evidence cutoff is anchored to the time this forecast is RECORDED,
  // not the (potentially 24h-later) fixture kickoff. Otherwise results from
  // the previous few hours could influence tomorrow's pick while the stored
  // data_cutoff_at falsely claims they were embargoed.
  const cutoffMs = now - V4_EMBARGO_MS;
  const past = history.filter(h => h.status === "finished" && h.scheduled_at &&
    Date.parse(h.scheduled_at) < cutoffMs);
  const { matches } = prepareV5(past);
  const ok = targets.filter(t => shadowEligible(t, now));
  if (!ok.length) return [];
  const tgt: V5Match[] = ok.map(t => ({
    id: t.id, at: Date.parse(t.scheduled_at!), a: t.team1_id!, b: t.team2_id!, sa: 0, sb: 0,
    format: t.format!.toUpperCase() as V4Format, tournament: t.tournament_id ?? null, stage: stageKind(t.stage),
  }));
  const all = [...matches, ...tgt].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
  const only = new Set(tgt.map(t => t.id));
  const elo = new Map(walkV4(all, V4_BASELINE, only).filter(r => only.has(r.id)).map(r => [r.id, r]));
  const v5 = new Map(walkV5(all, V5_SHADOW_PARAMS, { forecastOnly: only }).rows.filter(r => only.has(r.id)).map(r => [r.id, r]));
  const historyKey = `${matches.length}:${matches.at(-1)?.id ?? "-"}:${matches.at(-1)?.at ?? 0}`;
  const cutoff = new Date(cutoffMs).toISOString();
  return ok.flatMap(t => {
    const e = elo.get(t.id)!, c = v5.get(t.id)!;
    const base = { match_id: t.id, team1_id: t.team1_id!, team2_id: t.team2_id!, format: t.format!.toUpperCase() as V4Format,
      scheduled_at: t.scheduled_at!, data_cutoff_at: cutoff };
    const fixture = `${t.id}|${t.team1_id}|${t.team2_id}|${base.format}|${t.scheduled_at}|${historyKey}`;
    return [
      { ...base, model_version: SHADOW_CHAMPION, model_role: "champion" as const, team1_prob: r6(e.p), chosen_team_id: side(r6(e.p), t),
        hashInput: `${SHADOW_CHAMPION}|${fixture}|nA=${e.nA}|nB=${e.nB}|p=${r6(e.p)}`,
        coverage: { seriesTeam1: e.nA, seriesTeam2: e.nB, newTeam: Math.min(e.nA, e.nB) < 5 },
        inputs: { historySeries: matches.length, embargoHours: 24, oddsUsed: false } },
      { ...base, model_version: SHADOW_CHALLENGER, model_role: "challenger" as const, team1_prob: r6(c.p), chosen_team_id: side(r6(c.p), t),
        hashInput: `${SHADOW_CHALLENGER}|${fixture}|x=${c.x.map(r6).join(",")}|p=${r6(c.p)}`,
        coverage: { ...c.missing, fitted: c.fitted, seriesTeam1: c.nA, seriesTeam2: c.nB, reasons: v5LowConfidenceReasons(c) },
        inputs: { historySeries: matches.length, embargoHours: 24, oddsUsed: false, features: c.x.map(r6) } },
    ];
  });
}

export type ShadowV6Target = ShadowTarget & { tier?: string | null; tournament?: { tier?: string | null } | null };

/**
 * V6 challenger forecasts, recorded at most 6h before kickoff. History is
 * every series already finished in the DB whose planned start + conservative
 * series duration is <= the stored data cutoff (recording time minus a clock
 * margin). Target placeholders are never applied (`forecastOnly`).
 */
export function buildV6ShadowForecasts(history: readonly V6Raw[], targets: readonly ShadowV6Target[], now: number): ShadowForecastDraft[] {
  const cutoffMs = now - SHADOW_CLOCK_MARGIN_MS;
  const ok = targets.filter(t => shadowEligible(t, now, SHADOW_V6_WINDOW_MS));
  if (!ok.length) return [];
  const { matches } = prepareV6(history.filter(h => h.status === "finished" && h.scheduled_at &&
    Date.parse(h.scheduled_at) < cutoffMs));
  // Results still inside their series duration at the cutoff are dropped here
  // too, so the walk (asOf) and the stored cutoff can never disagree.
  const past = matches.filter(m => m.at + V6_SERIES_DURATION_MS[m.format] <= cutoffMs);
  const tgt: V6Match[] = ok.map(t => ({ id: t.id, at: Date.parse(t.scheduled_at!), a: t.team1_id!, b: t.team2_id!, sa: 0, sb: 0,
    format: t.format!.toUpperCase() as V4Format, tier: tierIndex(t.tier ?? t.tournament?.tier ?? null) }));
  const only = new Set(tgt.map(t => t.id));
  const all = [...past, ...tgt].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
  const rows = new Map(walkV6(all, V6_SHADOW_PARAMS, { asOf: cutoffMs, forecastOnly: only }).filter(r => only.has(r.id)).map(r => [r.id, r]));
  const rowsQ3 = new Map(walkV6(all, V6_SHADOW_PARAMS, { asOf: cutoffMs, forecastOnly: only, queueFix: true, priorFix: true }).filter(r => only.has(r.id)).map(r => [r.id, r]));
  const historyKey = `${past.length}:${past.at(-1)?.id ?? "-"}:${past.at(-1)?.at ?? 0}`;
  const cutoff = new Date(cutoffMs).toISOString();
  return ok.flatMap(t => ([[SHADOW_V6, rows], [SHADOW_V6_Q3, rowsQ3]] as const).flatMap(([version, src]) => {
    const r = src.get(t.id);
    if (!r) return [];
    const p = r6(r.p);
    const format = t.format!.toUpperCase() as V4Format;
    const fixture = `${t.id}|${t.team1_id}|${t.team2_id}|${format}|${t.scheduled_at}|${historyKey}`;
    return [{ match_id: t.id, team1_id: t.team1_id!, team2_id: t.team2_id!, format, scheduled_at: t.scheduled_at!,
      data_cutoff_at: cutoff, model_version: version, model_role: "challenger" as const, team1_prob: p, chosen_team_id: side(p, t),
      hashInput: `${version}|${fixture}|nA=${r.nA}|nB=${r.nB}|prior=${r.priorA},${r.priorB}|p=${p}`,
      coverage: { seriesTeam1: r.nA, seriesTeam2: r.nB, newTeam: Math.min(r.nA, r.nB) < 5, priorTeam1: r.priorA, priorTeam2: r.priorB,
        eventTier: t.tier ?? t.tournament?.tier ?? null },
      inputs: { historySeries: past.length, availability: "series_duration", seriesDurationHours: { BO1: 2, BO3: 5, BO5: 8 },
        recordWindowHours: 6, params: V6_SHADOW_PARAMS, oddsUsed: false, ...(version === SHADOW_V6_Q3 ? { resultOrder: "availability_once", priorOrder: "first_event" } : {}) } }];
  }));
}

/** V7 has the champion's 24h embargo and T-24h recording window. Both result
 * availability and roster events are capped at recording time minus margin.
 * evidenceHash binds the complete server-loaded, as-of event snapshot. */
export function buildV7ShadowForecasts(history: readonly V4Raw[], targets: readonly ShadowTarget[], now: number,
  events: readonly V7RosterEvent[], evidenceHash: string): ShadowForecastDraft[] {
  const cutoffMs = now - SHADOW_CLOCK_MARGIN_MS;
  const ok = targets.filter(t => shadowEligible(t, now));
  if (!ok.length) return [];
  const { matches } = prepareMatches(history.filter(h => h.status === "finished" && h.scheduled_at &&
    Date.parse(h.scheduled_at) < cutoffMs - V4_EMBARGO_MS));
  const tgt = ok.map(t => ({ id: t.id, at: Date.parse(t.scheduled_at!), a: t.team1_id!, b: t.team2_id!, sa: 0, sb: 0,
    format: t.format!.toUpperCase() as V4Format }));
  const only = new Set(tgt.map(t => t.id));
  const rows = new Map(walkV7([...matches, ...tgt], V7_SHADOW_PARAMS, events,
    { asOf: cutoffMs, forecastOnly: only }).filter(r => only.has(r.id)).map(r => [r.id, r]));
  return ok.flatMap(t => {
    const r = rows.get(t.id);
    if (!r) return [];
    const p = r6(r.p), format = t.format!.toUpperCase() as V4Format;
    return [{ match_id: t.id, team1_id: t.team1_id!, team2_id: t.team2_id!, format, scheduled_at: t.scheduled_at!,
      data_cutoff_at: new Date(cutoffMs).toISOString(), model_version: SHADOW_V7, model_role: "challenger" as const,
      team1_prob: p, chosen_team_id: side(p, t),
      hashInput: `${SHADOW_V7}|${t.id}|${t.team1_id}|${t.team2_id}|${format}|${t.scheduled_at}|${cutoffMs}|${evidenceHash}|${r.ratingA}|${r.ratingB}|${r.nA}|${r.nB}|${p}`,
      coverage: { seriesTeam1: r.nA, seriesTeam2: r.nB, newTeam: Math.min(r.nA, r.nB) < 5,
        rosterMissingTeam1: r.rosterA?.changed == null, rosterMissingTeam2: r.rosterB?.changed == null,
        shrinksTeam1: r.shrinksA, shrinksTeam2: r.shrinksB },
      inputs: { historySeries: matches.length, embargoHours: 24, recordWindowHours: 24, params: V7_SHADOW_PARAMS,
        prior: 1500, oddsUsed: false, rosterEvidenceHash: evidenceHash, rosterTeam1: r.rosterA, rosterTeam2: r.rosterB,
        rosterPolicy: "edition_boundary; Valve first, PandaScore declared-roster fallback; exactly five unique players" } }];
  });
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export type ShadowRow = {
  id: string; match_id: string; model_version: string; model_role: string; team1_id: string; team2_id: string;
  format: string; scheduled_at: string; created_at: string; team1_prob: number | string; outcome: string;
  team1_won: boolean | null; settle_reason: string | null;
};

export type ShadowDecision =
  | { action: "wait"; reason: string }
  | { action: "void"; reason: string }
  | { action: "settle"; winnerTeamId: string; team1Won: boolean };

/** Same official-result rules as every other ledger; plus a defensive check
 * that the forecast was recorded strictly before the planned kickoff. */
export function shadowSettlementDecision(row: Pick<ShadowRow, "team1_id" | "team2_id" | "scheduled_at" | "created_at">, m: SettlementMatch): ShadowDecision {
  if (!(Date.parse(row.created_at) < Date.parse(row.scheduled_at))) return { action: "void", reason: "recorded_after_kickoff" };
  const d = pickSettlementDecision({ predicted_team_id: row.team1_id, scheduled_at: row.scheduled_at, created_at: row.created_at,
    team1_id: row.team1_id, team2_id: row.team2_id }, m);
  if (d.action === "settle") return { action: "settle", winnerTeamId: d.winnerTeamId, team1Won: d.winnerTeamId === row.team1_id };
  return d;
}

type Seg = "ALL" | V4Format;
export type ShadowModelMetrics = {
  n: number; brier: number | null; logLoss: number | null; decided: number; correct: number;
  accuracy: number | null; wilson95: { lower: number; upper: number } | null;
};
function modelMetrics(rows: { p: number; y: number }[]): ShadowModelMetrics {
  const n = rows.length;
  let b = 0, l = 0, dec = 0, ok = 0;
  for (const r of rows) {
    const q = Math.min(0.99, Math.max(0.01, r.p));
    b += (q - r.y) ** 2; l += -(r.y * Math.log(q) + (1 - r.y) * Math.log(1 - q));
    if (r.p !== 0.5) { dec++; if ((r.p > 0.5) === (r.y === 1)) ok++; }
  }
  return { n, brier: n ? b / n : null, logLoss: n ? l / n : null, decided: dec, correct: ok,
    accuracy: dec ? ok / dec : null, wilson95: wilson(ok, dec) };
}

export type ShadowScoreboard = {
  status: "aguardando partidas" | "amostra insuficiente" | "avaliável";
  segments: Record<Seg, { pairs: number; champion: ShadowModelMetrics; challenger: ShadowModelMetrics;
    deltaLogLoss: { mean: number; lower: number; upper: number } | null; verdict: string }>;
  pending: number; voided: Record<string, number>; unpaired: number; total: number;
  firstRecordedAt: string | null; lastRecordedAt: string | null;
};

/**
 * Only fixtures where BOTH models were recorded and settled count (paired).
 * Pending/void/unpaired are reported, never dropped silently.
 */
export function shadowScoreboard(allRows: readonly ShadowRow[], challengerVersion: string = SHADOW_CHALLENGER, label = "V5"): ShadowScoreboard {
  // Explicit version pair: even unknown challengers must not affect this board.
  const rows = allRows.filter(r => r.model_version === SHADOW_CHAMPION || r.model_version === challengerVersion);
  const pending = rows.filter(r => r.outcome === "pending").length;
  const voided: Record<string, number> = {};
  // Extended reasons ("kickoff_changed|seen_scheduled_at=...") group by their key.
  for (const r of rows) if (r.outcome === "void") { const k = voidReasonKey(r.settle_reason); voided[k] = (voided[k] ?? 0) + 1; }
  const settled = rows.filter(r => r.outcome === "settled" && r.team1_won !== null);
  const by = new Map<string, { c?: ShadowRow; v?: ShadowRow }>();
  for (const r of settled) {
    const e = by.get(r.match_id) ?? {};
    if (r.model_role === "champion") e.c = r; else if (r.model_role === "challenger") e.v = r;
    by.set(r.match_id, e);
  }
  // Never compare forecasts from incompatible fixture snapshots or conflicting
  // settlements. Treat these as unpaired instead of publishing false metrics.
  const pairs = [...by.values()].filter(e => {
    if (!e.c || !e.v) return false;
    const c = e.c, v = e.v;
    return c.team1_id === v.team1_id && c.team2_id === v.team2_id &&
      c.format === v.format && c.scheduled_at === v.scheduled_at &&
      c.team1_won === v.team1_won &&
      c.model_version === SHADOW_CHAMPION && v.model_version === challengerVersion;
  }) as { c: ShadowRow; v: ShadowRow }[];
  const unpaired = settled.length - pairs.length * 2;
  const toRow = (r: ShadowRow): V4Row => ({ id: r.match_id, at: Date.parse(r.scheduled_at), format: r.format as V4Format,
    p: Number(r.team1_prob), y: r.team1_won ? 1 : 0, nA: 0, nB: 0 });
  const seg = (f: Seg) => {
    const ps = pairs.filter(p => f === "ALL" || p.c.format === f);
    const c = ps.map(p => toRow(p.c)), v = ps.map(p => toRow(p.v));
    const d = ps.length ? pairedDelta(c, v, 1000) : null;
    const delta = d && d.logLoss ? d.logLoss : null;
    const verdict = ps.length === 0 ? "aguardando partidas" : ps.length < SHADOW_MIN_N ? "amostra insuficiente" :
      delta!.lower > 0 ? `${label} melhor (IC95 > 0)` : delta!.upper < 0 ? `${label} pior (IC95 < 0)` : "inconclusivo (IC cruza 0)";
    return { pairs: ps.length, champion: modelMetrics(c), challenger: modelMetrics(v), deltaLogLoss: delta, verdict };
  };
  const segments = { ALL: seg("ALL"), BO1: seg("BO1"), BO3: seg("BO3"), BO5: seg("BO5") };
  const times = rows.map(r => r.created_at).sort();
  return {
    status: segments.ALL.pairs === 0 ? "aguardando partidas" : segments.ALL.pairs < SHADOW_MIN_N ? "amostra insuficiente" : "avaliável",
    segments, pending, voided, unpaired, total: rows.length,
    firstRecordedAt: times[0] ?? null, lastRecordedAt: times.at(-1) ?? null,
  };
}
