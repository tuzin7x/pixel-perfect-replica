/**
 * CitoAPI adapter for PRIVATE, MANUAL CS2 live-data evaluation.
 * Never call from browsers. Never commit a Cito key. No auto polling:
 * the free tier has a small monthly request allowance.
 * Do not persist or redistribute Cito payloads until license allows it.
 */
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
const NUM_CACHE_KEYS = 10;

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

async function get(path: string): Promise<CitoResult> {
  const token = process.env["CITO_API_KEY"]?.trim();
  if (!token) throw new Error("Adicione CITO_API_KEY aos Secrets do Lovable.");
  const cached = cache.get(path);
  if (cached && Date.now() - cached.at < CACHE_MS) return { ...cached.value, cached: true };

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

export async function citoLiveList() {
  const result = await get("/live");
  return { ...result, matches: normalizeCitoLiveList(result.data), data: null };
}

export type CitoDetailKind = "overview" | "state" | "scoreboard" | "player-stats" | "veto";
export async function citoMatchDetail(id: string, kind: CitoDetailKind) {
  citoMatchId(id);
  const suffix = kind === "veto" ? "/matches/" + id + "/veto"
    : kind === "overview" ? "/live/" + id + "?include=rounds"
    : "/live/" + id + "/" + kind;
  return { kind, matchId: id, ...await get(suffix) };
}
