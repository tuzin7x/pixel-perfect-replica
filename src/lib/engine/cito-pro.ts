/**
 * Pure rules for the CitoAPI Pro integration (no I/O). Everything here is
 * EVALUATION-ONLY plumbing: nothing produces a probability, a pick, a gate or
 * a stake, and Cito odds never feed a model (AGENTS.md "Odds never feed the
 * model"). Sources (public docs, read 2026-11-09):
 *  - plans/limits: https://citoapi.com/pricing/ , https://citoapi.com/docs/rate-limits/
 *  - endpoints:    https://citoapi.com/docs/api/cs2/ , .../cs2/matches/ , .../cs2/odds/
 *  - licence:      https://citoapi.com/terms/
 *
 * Licence decision (see docs/integrations/cito-pro.md): we keep only the
 * factual fields each pre-registered test needs (ids, veto order, per-map
 * player lines, quotes with their time), never the raw payload, never images
 * or names beyond the team names needed to link, and nothing is redistributed
 * (admin-only tables, no public export).
 */

export const CITO_MATCH_ID = /^cs2-match-[0-9]{1,16}$/;
export const CITO_TEAM_ID = /^cs2-team-[0-9]{1,16}$/;
export const CITO_PLAYER_ID = /^cs2-player-[0-9]{1,16}$/;
export const CITO_MAP_ID = /^cs2-match-[0-9]{1,16}-map-[0-9]{1,2}$/;

/** Automatic Pro collection pauses below this many monthly requests left (same reserve as the live view in cito.server.ts). */
export const CITO_AUTOMATIC_RESERVE = 100;
/** The low-frequency link job (also on the free plan) switches itself off below this. */
export const CITO_LINK_RESERVE = 20;
/** Stay under the plan's published 100/min (Pro) even though only 1,200/min is enforced. */
export const CITO_PRO_MAX_PER_MINUTE = 90;
/** Free plan: one `/matches/upcoming` read per day for linking; Pro: every 15 min. */
export const CITO_LINK_FREE_EVERY_MS = 24 * 3600_000;
export const CITO_LINK_PRO_EVERY_MS = 15 * 60_000;
/** Per-map stats enter a forecast recorded at t only if fetched <= t AND series start + 24h <= t. */
export const CITO_STATS_EMBARGO_MS = 24 * 3600_000;
/** Paid tiers that include odds, webhooks and the full archive (X-Cito-Tier / `/health` tier). */
export const CITO_PRO_TIERS = ["PRO", "BUSINESS", "ENTERPRISE"] as const;

const H = 3600_000;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => {
  const s = str(v, 40); if (!s) return null;
  const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const id = (v: unknown, re: RegExp): string | null => { const s = str(v, 64); return s && re.test(s) ? s : null; };

/** `CITO_PRO_ENABLED` is on only for an explicit true-ish value; anything else (unset, typo) is off. */
export function parseCitoProFlag(raw: string | undefined | null): boolean {
  return /^(1|true|on|yes|sim)$/i.test((raw ?? "").trim());
}

export type CitoProState = "desligado" | "aguardando_chave" | "aguardando_plano" | "ativo";
/** Admin status: flag off < key/secret missing < key on a plan without Pro features < active. */
export function citoProState(s: { flag: boolean; hasKey: boolean; hasWebhookSecret: boolean; tier: string | null }): CitoProState {
  if (!s.flag) return "desligado";
  if (!s.hasKey || !s.hasWebhookSecret) return "aguardando_chave";
  if (!s.tier || !(CITO_PRO_TIERS as readonly string[]).includes(s.tier.toUpperCase())) return "aguardando_plano";
  return "ativo";
}

export type CitoRateHeaders = {
  tier: string | null;
  minuteRemaining: number | null;
  monthlyLimit: number | null;
  monthlyRemaining: number | null;
  monthlyResetAt: string | null;
};
const headerNum = (h: Headers, k: string) => { const v = h.get(k); const n = v === null ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
/** Quota headers documented at https://citoapi.com/docs/rate-limits/ (monthly reset is unix seconds). */
export function parseRateHeaders(h: Headers): CitoRateHeaders {
  const reset = headerNum(h, "x-ratelimit-monthly-reset");
  return {
    tier: str(h.get("x-cito-tier"), 20),
    minuteRemaining: headerNum(h, "x-ratelimit-remaining"),
    monthlyLimit: headerNum(h, "x-ratelimit-monthly-limit"),
    monthlyRemaining: headerNum(h, "x-ratelimit-monthly-remaining"),
    monthlyResetAt: reset !== null && reset > 0 ? new Date(reset * 1000).toISOString() : null,
  };
}

/** Milliseconds to wait after a 429: Retry-After (seconds), else body `retry_at`, else 60 s. Capped at 31 days. */
export function retryAfterMs(h: Headers, body: unknown, now: number): number {
  const ra = headerNum(h, "retry-after");
  if (ra !== null && ra >= 0) return Math.min(ra * 1000, 31 * 24 * H);
  const at = Date.parse(String(obj(obj(body)["error"])["retry_at"] ?? ""));
  if (Number.isFinite(at) && at > now) return Math.min(at - now, 31 * 24 * H);
  return 60_000;
}

/** Fixed-window minute limiter (per isolate; Cito's headers are the cross-isolate truth). */
export function minuteBudget(sent: readonly number[], now: number, max = CITO_PRO_MAX_PER_MINUTE): boolean {
  return sent.filter((t) => now - t < 60_000).length < max;
}

/** Should the link job read `/matches/upcoming` now? */
export function linkDue(lastSuccessAt: string | null, now: number, pro: boolean): boolean {
  if (!lastSuccessAt) return true;
  const t = Date.parse(lastSuccessAt);
  return !Number.isFinite(t) || now - t >= (pro ? CITO_LINK_PRO_EVERY_MS : CITO_LINK_FREE_EVERY_MS) - 30_000;
}
/** Fail closed: an unknown remaining count never allows an automatic call. */
export const quotaAllows = (remaining: number | null, reserve: number) => remaining !== null && remaining >= reserve;

// ---------------------------------------------------------------- schedule

export type CitoScheduled = {
  id: string; at: number; status: string | null; bestOf: number | null;
  team1Id: string | null; team2Id: string | null; team1Name: string; team2Name: string;
  odds: CitoOddsQuote[];
};
/** `/cs2/matches/upcoming` rows -> series usable by `engine/cito-link.ts` (team names are needed to link). */
export function parseCitoSchedule(data: unknown): CitoScheduled[] {
  if (!Array.isArray(data)) return [];
  return data.slice(0, 200).flatMap((e): CitoScheduled[] => {
    const m = obj(e);
    const sid = id(m["id"] ?? m["matchId"], CITO_MATCH_ID);
    const at = Date.parse(String(m["startsAt"] ?? ""));
    const t1 = str(m["team1Name"], 100), t2 = str(m["team2Name"], 100);
    if (!sid || !Number.isFinite(at) || !t1 || !t2) return [];
    return [{ id: sid, at, status: str(m["status"], 30), bestOf: num(m["bestOf"]),
      team1Id: id(m["team1Id"], CITO_TEAM_ID), team2Id: id(m["team2Id"], CITO_TEAM_ID),
      team1Name: t1, team2Name: t2, odds: parseCitoOdds(m["odds"], sid) }];
  });
}

// ---------------------------------------------------------------- odds

export type CitoOddsQuote = {
  citoMatchId: string; oddsKey: string; provider: string; market: string;
  team1Odds: number; team2Odds: number; team1Implied: number | null; team2Implied: number | null;
  bestBid: number | null; bestAsk: number | null; spread: number | null; liquidityUsd: number | null;
  marketStatus: string | null; capturedAt: string;
};
const odd = (v: unknown) => { const n = num(v); return n !== null && n > 1 && n < 1000 ? n : null; };
const prob = (v: unknown) => { const n = num(v); return n !== null && n >= 0 && n <= 1 ? n : null; };
/** Odds rows (`/cs2/matches/{id}/odds`, or `odds[]` embedded in the schedule). Only series and map winner markets. */
export function parseCitoOdds(list: unknown, citoMatchId: string): CitoOddsQuote[] {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).flatMap((e): CitoOddsQuote[] => {
    const q = obj(e);
    const market = str(q["market"], 30), key = str(q["oddsKey"], 80), provider = str(q["provider"], 40);
    const capturedAt = iso(q["capturedAt"]);
    const o1 = odd(q["team1Odds"]), o2 = odd(q["team2Odds"]);
    if (!market || !/^(h2h|map_h2h_[1-9])$/.test(market) || !key || !provider || !capturedAt || o1 === null || o2 === null) return [];
    const mid = id(q["matchId"], CITO_MATCH_ID);
    if (mid && mid !== citoMatchId) return [];
    return [{ citoMatchId, oddsKey: key, provider, market, team1Odds: o1, team2Odds: o2,
      team1Implied: prob(q["team1ImpliedProb"]), team2Implied: prob(q["team2ImpliedProb"]),
      bestBid: prob(q["bestBid"]), bestAsk: prob(q["bestAsk"]), spread: prob(q["spread"]),
      liquidityUsd: num(q["liquidityUsd"]), marketStatus: str(q["marketStatus"], 20), capturedAt }];
  });
}
/** Evaluation reads only quotes captured strictly before the REAL start (like every CLV reader). */
export const oddsBeforeStart = (q: { capturedAt: string }, realStart: number) => Date.parse(q.capturedAt) < realStart;
/** Test (c) needs a non-prediction-market book; Cito documents its CS2 odds as `prediction_market`. */
export const isTraditionalBook = (provider: string) => !/prediction|polymarket|kalshi|exchange/i.test(provider);

// ---------------------------------------------------------------- veto

export type CitoVetoAction = "ban" | "pick" | "decider";
export type CitoVetoStep = { order: number; action: CitoVetoAction; map: string; teamId: string | null };
export type CitoVeto = {
  citoMatchId: string; seriesStatus: string | null; vetoStatus: string | null; bestOf: number | null;
  team1Id: string | null; team2Id: string | null; announcedAt: string | null; steps: CitoVetoStep[];
};
const ACTION: Record<string, CitoVetoAction> = { ban: "ban", remove: "ban", pick: "pick", decider: "decider", left_over: "decider", leftover: "decider", remaining: "decider" };

/** `/cs2/matches/{id}/veto` (or a schedule row's `vetoOrder`) -> normalised veto, no names/images kept. */
export function parseCitoVeto(data: unknown): CitoVeto | null {
  const d = obj(data);
  const citoMatchId = id(d["matchId"] ?? d["id"], CITO_MATCH_ID);
  if (!citoMatchId) return null;
  const raw = Array.isArray(d["vetoOrder"]) ? (d["vetoOrder"] as unknown[]) : [];
  const steps: CitoVetoStep[] = [];
  for (const e of raw.slice(0, 12)) {
    const s = obj(e);
    const action = ACTION[String(s["action"] ?? "").toLowerCase()];
    const map = str(s["map"] ?? s["mapName"], 40)?.toLowerCase().replace(/^de_/, "") ?? null;
    const order = num(s["order"]);
    // An unknown action or a missing map makes the whole veto unusable (never guess).
    if (!action || !map || order === null) return { citoMatchId, seriesStatus: str(d["status"], 30), vetoStatus: "unparsed",
      bestOf: num(d["bestOf"]), team1Id: id(d["team1Id"], CITO_TEAM_ID), team2Id: id(d["team2Id"], CITO_TEAM_ID), announcedAt: null, steps: [] };
    steps.push({ order, action, map, teamId: id(s["teamId"], CITO_TEAM_ID) });
  }
  steps.sort((a, b) => a.order - b.order);
  // No announcement time is documented today; accept one only if the provider names it explicitly.
  const announcedAt = iso(d["vetoAnnouncedAt"] ?? d["vetoCompletedAt"] ?? d["vetoUpdatedAt"]);
  return { citoMatchId, seriesStatus: str(d["status"], 30), vetoStatus: str(d["vetoStatus"], 30), bestOf: num(d["bestOf"]),
    team1Id: id(d["team1Id"], CITO_TEAM_ID), team2Id: id(d["team2Id"], CITO_TEAM_ID), announcedAt, steps };
}

export type VetoDecision = { ok: true } | { ok: false; reason: "status" | "not_announced" | "empty" | "team_missing" | "repeated_map" | "no_ban_or_pick" | "foreign_team" };
const LIVE_OR_DONE = /^(live|running|in_progress|completed|finished|ended)$/i;
/**
 * Placeholder guard (Engenheiro de Dados, 2026-11-09): `/matches/upcoming` returns
 * `vetoStatus: "complete"` days ahead with only "pick", null teams and repeated maps.
 * A veto is accepted only when ALL hold:
 *  - the series is live/finished, or the provider gives an explicit announcement time;
 *  - every ban and pick names a team (the decider is left over by rule and may have none)
 *    and that team is one of the two series teams when they are known;
 *  - no map repeats;
 *  - at least one ban and one pick.
 */
export function vetoAcceptance(v: CitoVeto): VetoDecision {
  if (v.vetoStatus !== null && !/^complete(d)?$/i.test(v.vetoStatus)) return { ok: false, reason: "status" };
  if (!LIVE_OR_DONE.test(v.seriesStatus ?? "") && !v.announcedAt) return { ok: false, reason: "not_announced" };
  if (!v.steps.length) return { ok: false, reason: "empty" };
  const teams = [v.team1Id, v.team2Id].filter(Boolean) as string[];
  for (const s of v.steps) {
    if (s.action === "decider") continue;
    if (!s.teamId) return { ok: false, reason: "team_missing" };
    if (teams.length === 2 && !teams.includes(s.teamId)) return { ok: false, reason: "foreign_team" };
  }
  if (new Set(v.steps.map((s) => s.map)).size !== v.steps.length) return { ok: false, reason: "repeated_map" };
  if (!v.steps.some((s) => s.action === "ban") || !v.steps.some((s) => s.action === "pick")) return { ok: false, reason: "no_ban_or_pick" };
  return { ok: true };
}
/** Canonical text of a veto (dedupe key, hashed server-side): order|action|map|team per step. */
export const vetoCanonical = (v: CitoVeto) => v.steps.map((s) => `${s.order}|${s.action}|${s.map}|${s.teamId ?? "-"}`).join(";");
/**
 * Test (a) uses a veto only if WE observed it (`known_at`, server clock) before the real
 * start; a provider announcement time alone is never trusted as knowledge time.
 */
export const vetoKnownBeforeStart = (knownAt: string, realStart: number) => Date.parse(knownAt) < realStart;

// ---------------------------------------------------------------- per-map player lines

export type CitoMapLine = {
  citoMatchId: string; citoMapId: string; mapNumber: number; mapName: string;
  mapStartedAt: string | null; mapEndedAt: string | null; winnerTeamId: string | null;
  team1Score: number | null; team2Score: number | null;
  playerId: string; teamId: string; kills: number | null; deaths: number | null; assists: number | null;
  adr: number | null; kast: number | null; rating: number | null; ratingVersion: string | null;
  headshots: number | null; firstKills: number | null; firstDeaths: number | null;
};
/**
 * `/cs2/matches/{id}/maps` -> one row per (map, player) of COMPLETED, actually played maps.
 * Only the per-map line of that game is kept: the nested `player`/`team` objects (career
 * rating, current team, world ranking) are request-date aggregates and are dropped, as are
 * names, photos and skins. Forfeits awarded before the start and unplayed maps give nothing.
 */
export function parseCitoMapLines(data: unknown, citoMatchId: string): CitoMapLine[] {
  if (!Array.isArray(data)) return [];
  const out: CitoMapLine[] = [];
  for (const e of data.slice(0, 7)) {
    const m = obj(e);
    const mapId = id(m["id"], CITO_MAP_ID), mapNumber = num(m["mapNumber"]), mapName = str(m["mapName"], 40);
    if (!mapId || !mapId.startsWith(citoMatchId + "-") || mapNumber === null || !mapName) continue;
    if (String(m["status"] ?? "") !== "completed" || m["isForfeit"] === true || m["resultType"] === "forfeit") continue;
    const lines = Array.isArray(m["playerStats"]) ? (m["playerStats"] as unknown[]) : [];
    for (const l of lines.slice(0, 12)) {
      const p = obj(l);
      const playerId = id(p["playerId"], CITO_PLAYER_ID), teamId = id(p["teamId"], CITO_TEAM_ID);
      if (!playerId || !teamId || (p["mapId"] !== undefined && p["mapId"] !== mapId)) continue;
      out.push({ citoMatchId, citoMapId: mapId, mapNumber, mapName: mapName.toLowerCase().replace(/^de_/, ""),
        mapStartedAt: iso(m["startedAt"]), mapEndedAt: iso(m["endedAt"]), winnerTeamId: id(m["winnerTeamId"], CITO_TEAM_ID),
        team1Score: num(m["team1Score"]), team2Score: num(m["team2Score"]),
        playerId, teamId, kills: num(p["kills"]), deaths: num(p["deaths"]), assists: num(p["assists"]),
        adr: num(p["adr"]), kast: prob(p["kast"]), rating: num(p["rating"]), ratingVersion: str(p["ratingVersion"], 30),
        headshots: num(p["headshots"]), firstKills: num(p["firstKills"]), firstDeaths: num(p["firstDeaths"]) });
    }
  }
  return out;
}

/** Earliest instant a stored line may enter anything recorded at t (24h embargo AND our own fetch time). */
export function citoLineUsableFrom(row: { series_started_at: string; fetched_at: string }): number {
  return Math.max(Date.parse(row.series_started_at) + CITO_STATS_EMBARGO_MS, Date.parse(row.fetched_at));
}
/** As-of filter for research: lines known (fetched) and out of the embargo at t. */
export function citoLinesAsOf<T extends { series_started_at: string; fetched_at: string }>(rows: readonly T[], t: number): T[] {
  return rows.filter((r) => Number.isFinite(citoLineUsableFrom(r)) && citoLineUsableFrom(r) <= t);
}

// ---------------------------------------------------------------- collector planning

export type LinkedFixture = { matchId: string; citoId: string; at: number; status: string; team1Id: string; team2Id: string };
/** Veto polling window: from T-2h to T+4h (a veto is usually published around the start), until one is accepted. */
export function vetoDue(f: LinkedFixture, now: number, hasAccepted: boolean): boolean {
  if (hasAccepted || f.status === "canceled" || f.status === "cancelled") return false;
  return f.at - now <= 2 * H && now - f.at <= 4 * H;
}
/** Free plan (2026-11-10): the free CitoAPI key also answers `/matches/{id}/veto` (checked
 * live: tier FREE, 200 with the full ban/pick order), but only 500 requests a month. So a
 * linked fixture is asked at most twice: once 12 to 2 minutes BEFORE kickoff (the veto as
 * pre-game information, dated by our clock) and, if that gave no accepted veto, once 15 to
 * 45 minutes AFTER kickoff (history of ban/pick tendencies). Never a third time. */
export const FREE_VETO_MAX_TRIES = 2;
export function freeVetoDue(f: LinkedFixture, now: number, hasAccepted: boolean, tries: number): boolean {
  if (hasAccepted || tries >= FREE_VETO_MAX_TRIES || f.status === "canceled" || f.status === "cancelled") return false;
  const minToKickoff = (f.at - now) / 60_000;
  if (tries === 0 && minToKickoff >= 2 && minToKickoff <= 12) return true;
  return minToKickoff <= -15 && minToKickoff >= -45;
}
/** Pure: veto requests the free collector may still make today, spreading what is left of
 * the month above the reserve over the days until the quota resets (never more than 12 a day). */
export function freeVetoDailyBudget(remaining: number | null, reserve: number, resetsAt: string | null, now: number): number {
  if (remaining === null || remaining <= reserve) return 0;
  const reset = resetsAt ? Date.parse(resetsAt) : NaN;
  const days = Number.isFinite(reset) && reset > now ? Math.max(1, Math.ceil((reset - now) / (24 * H))) : 30;
  return Math.min(12, Math.max(1, Math.floor((remaining - reserve) / days)));
}
/** Pure: requests the free post-game collector (per-map player lines) may make now. The veto
 * comes first: it keeps max(2, two thirds) of the budget of the last 24 h, except from 04:00
 * to 08:00 UTC (no linked fixture starts then: late night in Brazil, early morning in Europe),
 * when whatever was not used is released, so the quota is neither wasted nor taken from the veto. */
export function freeStatsBudget(dailyBudget: number, usedVeto: number, usedStats: number, hourUtc: number): number {
  const left = dailyBudget - usedVeto - usedStats;
  if (left <= 0) return 0;
  if (hourUtc >= 4 && hourUtc < 8) return left;
  const vetoShare = Math.min(dailyBudget, Math.max(2, Math.ceil((dailyBudget * 2) / 3)));
  return Math.max(0, Math.min(left, dailyBudget - vetoShare - usedStats));
}
/** Per-map lines: finished fixtures of the last 14 days without lines, not tried in the last 2h; teams playing in 48h first. */
export function statsQueue(fixtures: readonly LinkedFixture[], have: ReadonlySet<string>, triedRecently: ReadonlySet<string>,
  upcomingTeams: ReadonlySet<string>, now: number, limit: number): LinkedFixture[] {
  return fixtures
    .filter((f) => f.status === "finished" && now - f.at <= 14 * 24 * H && now - f.at >= H && !have.has(f.citoId) && !triedRecently.has(f.citoId))
    .sort((a, b) => Number(upcomingTeams.has(b.team1Id) || upcomingTeams.has(b.team2Id)) - Number(upcomingTeams.has(a.team1Id) || upcomingTeams.has(a.team2Id)) || b.at - a.at)
    .slice(0, limit);
}
