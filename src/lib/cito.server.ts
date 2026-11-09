/**
 * CitoAPI adapter for PRIVATE, MANUAL CS2 live-data evaluation.
 * Never call from browsers. Never commit a Cito key. No auto polling:
 * the free tier has a small monthly request allowance.
 * Never persist or redistribute Cito payloads. The Pro section at the end of
 * this file (behind CITO_PRO_ENABLED) feeds only the parsed, factual fields of
 * engine/cito-pro.ts into the admin-only tables of migration 0100
 * (licence notes in docs/integrations/cito-pro.md).
 */
import {
  CITO_AUTOMATIC_RESERVE, minuteBudget, parseCitoProFlag, parseRateHeaders, quotaAllows, retryAfterMs,
  CITO_MATCH_ID, type CitoRateHeaders,
} from "./engine/cito-pro";

const CITO_ORIGIN = "https://api.citoapi.com";
const API_PREFIX = "/api/v1/cs2";
const MATCH_ID = /^cs2-match-[0-9]{1,16}$/;
export type CitoLiveMatch = {
  id: string;
  event: string | null;
  status: string | null;
  team1: string;
  team2: string;
  bestOf: number | null;
  score1: number | null;
  score2: number | null;
  map: string | null;
  mapScore1: number | null;
  mapScore2: number | null;
  round: number | null;
  updatedAt: string | null;
};

const cache = new Map<string,{ at: number; value: CitoResult }>();
const CACHE_MS = 120_000;
const PORTRAIT_CACHE_MS = 24 * 60 * 60_000;
const NUM_CACHE_KEYS = 40;

export type CitoJson = string | number | boolean | null | CitoJson[] | { [key: string]: CitoJson };
export type CitoResult = {
  data: CitoJson;
  fetchedAt: string;
  delaySeconds: number | null;
  cached: boolean;
};

function object(value: unknown): Record<string,unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string,unknown> : {};
}
function asString(value: unknown): string | null {
  return typeof value === "string" && value.length < 400 ? value : null;
}
function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function deepClean(value: unknown, depth = 0): CitoJson {
  // mapRounds[].rounds[] and game/player metadata nest deeper than five levels.
  if (depth > 10) return null;
  if (Array.isArray(value)) return value.slice(0, 80).map(v => deepClean(v, depth + 1));
  if (value && typeof value === "object") {
    const target: Record<string,CitoJson> = {};
    for (const [key, item] of Object.entries(value).slice(0,100)) {
      if (/odds|betting|bookmaker|polymarket|market|api.?key|secret|token|password|authorization/i.test(key)) continue;
      target[key] = deepClean(item,depth + 1);
    }
    return target;
  }
  if (typeof value === "string") return value.slice(0, 400);
  return typeof value === "number" || typeof value === "boolean" || value === null ? value : null;
}

export function hasCitoKey(): boolean {
  return Boolean(process.env["CITO_API_KEY"]?.trim());
}

type CitoQuota = {
  tier: string | null;
  remaining: number | null;
  limit: number | null;
  resetsAt: string | null;
  automaticAllowed: boolean;
};
let quotaCache: {at: number; value: CitoQuota}|null = null;

/** Provider's /health endpoint is free and authoritative for remaining allowance. */
export async function citoQuota(): Promise<CitoQuota> {
  const key = process.env["CITO_API_KEY"]?.trim();
  if (!key) throw new Error("Adicione CITO_API_KEY aos Secrets do Lovable.");
  if (quotaCache && Date.now()-quotaCache.at < 60_000) return quotaCache.value;
  let response: Response;
  try {
    response = await fetch("https://api.citoapi.com/api/v1/health", {
      headers: {"x-api-key":key,Accept:"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(12_000),
    });
  } catch { throw new Error("Não foi possível verificar a cota CitoAPI."); }
  if (!response.ok) throw new Error("A CitoAPI não permitiu verificar a cota do plano.");
  const data=object(await response.json());
  const month=object(object(data["rateLimit"])["monthly"]);
  const remaining=asNumber(month["remaining"]);
  const limit=asNumber(month["limit"]);
  const quota: CitoQuota = {
    tier:asString(data["tier"]),
    remaining,limit,resetsAt:asString(month["resetsAt"]),
    // Fail closed if the provider gives no monthly counter.
    automaticAllowed: remaining!==null && remaining>CITO_AUTOMATIC_RESERVE,
  };
  quotaCache={at:Date.now(),value:quota};
  return quota;
}

async function get(path: string, automatic = false): Promise<CitoResult> {
  const token = process.env["CITO_API_KEY"]?.trim();
  if (!token) throw new Error("Adicione CITO_API_KEY aos Secrets do Lovable.");
  const cached = cache.get(path);
  if (cached && Date.now() - cached.at <
    (path.startsWith("/players?teamId=") ? PORTRAIT_CACHE_MS : CACHE_MS))
    return { ...cached.value, cached: true };
  if (automatic) {
    const quota = await citoQuota();
    if (!quota.automaticAllowed) {
      throw new Error("Consulta automática pausada para preservar pelo menos 100 requisições da CitoAPI. Restantes: " +
        (quota.remaining ?? "desconhecido") + ".");
    }
  }

  // Paths can only be produced by functions below using a strict match ID.
  const url = new URL(API_PREFIX + path, CITO_ORIGIN);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "x-api-key": token, "Accept": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("Não foi possível acessar CitoAPI. Confira a conexão do servidor.");
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("CitoAPI recusou a chave ou o acesso do plano.");
  if (response.status === 429)
    throw new Error("Cota ou limite da CitoAPI atingido. Não repita a consulta.");
  if (!response.ok)
    throw new Error("Consulta CitoAPI indisponível (HTTP " + response.status + ").");

  let responseBody: unknown;
  try { responseBody = await response.json(); }
  catch { throw new Error("A CitoAPI não retornou JSON válido."); }
  const parsed = object(responseBody);
  if (parsed["success"] !== true) throw new Error("A CitoAPI retornou falha na consulta.");
  const payload = deepClean(parsed["data"]);
  const rawDelay = response.headers.get("X-Cito-Data-Delay-Seconds");
  const header = rawDelay === null ? NaN : Number(rawDelay);
  const result: CitoResult = {
    data: payload,
    fetchedAt: new Date().toISOString(),
    delaySeconds: Number.isFinite(header) && header >= 0 ? header : null,
    cached: false,
  };
  if (cache.size >= NUM_CACHE_KEYS) cache.delete(cache.keys().next().value!);
  cache.set(path, {at: Date.now(),value: result});
  return result;
}

export function citoMatchId(id: string): string {
  if (!MATCH_ID.test(id)) throw new Error("ID CitoAPI inválido. Escolha uma partida da lista.");
  return id;
}

export function normalizeCitoLiveList(value: unknown): CitoLiveMatch[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0,60).flatMap((entry): CitoLiveMatch[] => {
    const item = object(entry);
    const matchId = asString(item["matchId"]) ?? asString(item["id"]);
    if (!matchId || !MATCH_ID.test(matchId)) return [];
    const score = object(item["score"]);
    const mapScore = object(item["currentMapScore"]);
    return [{
      id: matchId,
      event: asString(item["eventName"]),
      status: asString(item["status"]),
      team1: asString(item["team1Name"]) ?? "Equipe 1",
      team2: asString(item["team2Name"]) ?? "Equipe 2",
      bestOf: asNumber(item["bestOf"]),
      score1: asNumber(score["team1"]) ?? asNumber(item["team1Score"]),
      score2: asNumber(score["team2"]) ?? asNumber(item["team2Score"]),
      map: asString(item["currentMap"]),
      mapScore1: asNumber(mapScore["team1"]),
      mapScore2: asNumber(mapScore["team2"]),
      round: asNumber(item["currentRound"]),
      updatedAt: asString(item["lastSyncedAt"]) ?? asString(item["updatedAt"]),
    }];
  });
}

export async function citoLiveList(automatic = false) {
  const result = await get("/live",automatic);
  return { ...result, matches: normalizeCitoLiveList(result.data), data: null };
}

/** Catalog photos are matched to the five verified live participants on the client. */
export type CitoPortrait = { id: string | null; teamId: string; nickname: string; imageUrl: string };
const CITO_TEAM_ID = /^cs2-team-[0-9]{1,16}$/;
const CITO_PLAYER_IMAGE = /^https:\/\/api\.citoapi\.com\/api\/v1\/public\/images\/cs2\/[a-z0-9/_-]+\.(?:webp|png|jpe?g)$/i;

export async function citoTeamPortraits(teamIds: [string, string], automatic = true) {
  if (teamIds[0] === teamIds[1] || teamIds.some(id => !CITO_TEAM_ID.test(id)))
    throw new Error("As equipes da CitoAPI são inválidas.");
  const responses = await Promise.allSettled(teamIds.map(id=>
    get("/players?teamId=" + encodeURIComponent(id) + "&limit=50",automatic)));
  const portraits: CitoPortrait[]=[];
  for (let index=0;index<teamIds.length;index++) {
    const result=responses[index];
    if (result?.status !== "fulfilled" || !Array.isArray(result.value.data)) continue;
    for (const value of result.value.data.slice(0,50)) {
      const p=object(value), url=asString(p["imageUrl"]) ?? asString(p["playerImageUrl"]);
      const nickname=asString(p["nickname"]);
      const id=asString(p["id"]);
      // currentTeamId identifies the current team. A missing ID does not
      // authenticate the record, so do not substitute a photo by nickname alone.
      if (!url || !CITO_PLAYER_IMAGE.test(url) || !nickname ||
          asString(p["currentTeamId"]) !== teamIds[index]) continue;
      portraits.push({id, teamId:teamIds[index]!, nickname, imageUrl:url});
    }
  }
  return {portraits, fromCache:responses.every(r=>r.status==="fulfilled"&&r.value.cached)};
}

export type CitoDetailKind = "overview" | "state" | "scoreboard" | "player-stats" | "veto";
export async function citoMatchDetail(id: string, kind: CitoDetailKind, automatic = false) {
  citoMatchId(id);
  const suffix = kind === "veto" ? "/matches/" + id + "/veto"
    : kind === "overview" ? "/live/" + id + "?include=rounds"
    : "/live/" + id + "/" + kind;
  return { kind, matchId: id, ...await get(suffix,automatic) };
}

// ============================================================================
// Cito Pro client (typed, server-only). Everything below is idle unless
// CITO_PRO_ENABLED is on, except `citoUpcomingForLinking` (the owner-approved
// low-frequency link job, also on the free plan). Raw payloads are parsed by
// engine/cito-pro.ts and never persisted. Limits: https://citoapi.com/docs/rate-limits/
// ============================================================================

export const citoProEnabled = (): boolean => parseCitoProFlag(process.env["CITO_PRO_ENABLED"]);
export const hasCitoWebhookSecret = (): boolean => (process.env["CITO_WEBHOOK_SECRET"]?.trim().length ?? 0) >= 16;

export class CitoRequestError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number | null = null,
    public readonly retryAt: string | null = null) { super(message); this.name = "CitoRequestError"; }
}
export type CitoProCall = { data: unknown; meta: unknown; sourceUrl: string; fetchedAt: string; quota: CitoRateHeaders };
type ProDeps = { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number };

/** Per-isolate state: sent timestamps (minute window), pause after a 429, last quota headers. */
const pro = { sent: [] as number[], pausedUntil: 0, last: null as (CitoRateHeaders & { at: number }) | null, requests: 0 };
export function citoProCounters() {
  return { requests: pro.requests, pausedUntil: pro.pausedUntil ? new Date(pro.pausedUntil).toISOString() : null,
    lastQuota: pro.last ? { ...pro.last, at: new Date(pro.last.at).toISOString() } : null };
}
/** Tests only. */
export function resetCitoProState() { pro.sent = []; pro.pausedUntil = 0; pro.last = null; pro.requests = 0; quotaCache = null; }

async function monthlyRemaining(now: number): Promise<number | null> {
  // Headers from our own last call are fresh enough for 10 min; else /health (never counted).
  if (pro.last && now - pro.last.at < 10 * 60_000 && pro.last.monthlyRemaining !== null) return pro.last.monthlyRemaining;
  try { return (await citoQuota()).remaining; } catch { return null; }
}

/**
 * The only way the Pro collector reaches Cito. Order of checks, all BEFORE any fetch:
 * flag (unless `requirePro: false`), key, pause after a 429, minute budget (90/min),
 * monthly reserve (fail closed when unknown). One retry after 1 s on network/5xx;
 * a 429 pauses this isolate until Retry-After and is never retried in the same run.
 */
export async function citoProRequest(path: string, opts: { reserve: number; requirePro?: boolean } & ProDeps): Promise<CitoProCall> {
  const now = opts.now ?? Date.now;
  if (opts.requirePro !== false && !citoProEnabled()) throw new CitoRequestError("pro_disabled", "CITO_PRO_ENABLED desligado.");
  const key = process.env["CITO_API_KEY"]?.trim();
  if (!key) throw new CitoRequestError("no_key", "CITO_API_KEY ausente.");
  if (!/^\/cs2\/[A-Za-z0-9/_?&=.:-]+$/.test(path) || path.includes("..")) throw new CitoRequestError("bad_path", "Caminho CitoAPI inválido.");
  if (now() < pro.pausedUntil) throw new CitoRequestError("paused", "CitoAPI em pausa após limite.", 429, new Date(pro.pausedUntil).toISOString());
  if (!minuteBudget(pro.sent, now())) throw new CitoRequestError("minute_budget", "Limite local de requisições por minuto.");
  const remaining = await monthlyRemaining(now());
  if (!quotaAllows(remaining, opts.reserve))
    throw new CitoRequestError("quota_reserve", "Pausado para preservar a cota mensal da CitoAPI (restantes: " + (remaining ?? "desconhecido") + ").");
  // Pro paths carry their game segment ("/cs2/..."), so the prefix stops at /api/v1.
  const url = new URL("/api/v1" + path, CITO_ORIGIN);
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    pro.sent = pro.sent.filter((t) => now() - t < 60_000);
    pro.sent.push(now()); pro.requests++;
    try {
      response = await doFetch(url, { headers: { "x-api-key": key, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    } catch { response = null; }
    if (response && response.status < 500) break;
    if (attempt === 0) await sleep(1_000);
  }
  if (!response) throw new CitoRequestError("network", "CitoAPI inacessível.");
  const quota = parseRateHeaders(response.headers);
  pro.last = { ...quota, at: now() };
  let body: unknown = null;
  try { body = await response.json(); } catch { body = null; }
  if (response.status === 429) {
    pro.pausedUntil = now() + retryAfterMs(response.headers, body, now());
    throw new CitoRequestError("rate_limited", "CitoAPI pediu para esperar (429).", 429, new Date(pro.pausedUntil).toISOString());
  }
  const errCode = String(object(object(body)["error"])["code"] ?? "").replace(/[^A-Z_]/g, "").slice(0, 40);
  if (response.status === 401 || response.status === 403)
    throw new CitoRequestError(errCode || "forbidden", "CitoAPI recusou a chave ou o plano (" + (errCode || response.status) + ").", response.status);
  if (!response.ok) throw new CitoRequestError("http_" + response.status, "CitoAPI HTTP " + response.status + ".", response.status);
  const parsed = object(body);
  if (parsed["success"] !== true) throw new CitoRequestError("provider_failure", "A CitoAPI retornou falha.");
  return { data: parsed["data"] ?? null, meta: parsed["meta"] ?? null, sourceUrl: url.toString(), fetchedAt: new Date(now()).toISOString(), quota };
}

const proId = (id: string) => { if (!CITO_MATCH_ID.test(id)) throw new CitoRequestError("bad_id", "ID CitoAPI inválido."); return id; };
type ProOpts = { reserve?: number } & ProDeps;
const R = (o?: ProOpts) => ({ ...o, reserve: o?.reserve ?? CITO_AUTOMATIC_RESERVE });

/** Schedule (odds embedded on Pro keys). The link job calls it on the free plan too. */
export const citoUpcomingForLinking = (o: ProOpts & { reserve: number }) =>
  citoProRequest("/cs2/matches/upcoming?limit=100", { ...o, requirePro: false });
/** Veto in order (ban/pick/decider with the team). */
export const citoProVeto = async (id: string, o?: ProOpts) => citoProRequest("/cs2/matches/" + proId(id) + "/veto", R(o));
/** Maps of a series with per-map player lines and map start/end times (1 request per series). */
export const citoProMaps = async (id: string, o?: ProOpts) => citoProRequest("/cs2/matches/" + proId(id) + "/maps", R(o));
/** Current prediction-market quotes for a series (Pro). */
export const citoProOdds = async (id: string, o?: ProOpts) => citoProRequest("/cs2/matches/" + proId(id) + "/odds", R(o));
/** Line movement of the series-winner market since an ISO time (Pro). */
export const citoProOddsHistory = async (id: string, sinceIso: string, o?: ProOpts) => {
  const t = Date.parse(sinceIso);
  if (!Number.isFinite(t)) throw new CitoRequestError("bad_since", "Data inválida.");
  return citoProRequest("/cs2/matches/" + proId(id) + "/odds/history?market=h2h&since=" + new Date(t).toISOString(), R(o));
};
/** One series (status, start, veto) (Pro or free). */
export const citoProMatch = async (id: string, o?: ProOpts) => citoProRequest("/cs2/matches/" + proId(id), R(o));
