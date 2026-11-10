/**
 * OddsPapi (https://oddspapi.io), prepared 2026-11-10 and idle until the owner adds the free
 * key as the secret ODDSPAPI_API_KEY. Free plan: 250 requests a month, with odds history of
 * Pinnacle, bet365 and other books. For now only a read-only research probe for admins
 * (`/api/admin/oddspapi-probe`): the collector is written after the real answers are seen,
 * so no request of the small monthly quota is spent on a guessed response shape.
 * The key travels as the `apiKey` query parameter, so the full URL is never logged or returned.
 */
const HOST = "https://api.oddspapi.io";
const PROBE_PATHS: readonly RegExp[] = [
  /^\/v4\/sports(\?language=en)?$/,
  /^\/v4\/bookmakers$/,
  /^\/v4\/tournaments\?sportId=\d{1,4}$/,
  /^\/v4\/participants\?sportId=\d{1,4}$/,
  /^\/v4\/markets\?sportId=\d{1,4}$/,
  /^\/v4\/fixtures\?sportId=\d{1,4}&from=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z&to=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/,
  /^\/v4\/fixtures\?tournamentId=\d{1,8}$/,
  /^\/v4\/odds\?fixtureId=[A-Za-z0-9]{6,40}&bookmakers=[a-z0-9.,_-]{2,80}(&verbosity=[1-3])?$/,
  /^\/v4\/historical-odds\?fixtureId=[A-Za-z0-9]{6,40}&bookmakers=[a-z0-9.,_-]{2,80}$/,
  /^\/v4\/odds-by-tournaments\?bookmaker=[a-z0-9._-]{2,40}&tournamentIds=[0-9,]{1,80}$/,
];
export const oddspapiProbePathAllowed = (path: string): boolean =>
  typeof path === "string" && path.length <= 220 && PROBE_PATHS.some((r) => r.test(path));
export const hasOddspapiKey = (): boolean => (process.env["ODDSPAPI_API_KEY"]?.trim().length ?? 0) >= 8;

export async function oddspapiProbe(path: string, fetchImpl: typeof fetch = fetch): Promise<{ status: number; body: string }> {
  if (!oddspapiProbePathAllowed(path)) throw new Error("Caminho OddsPapi não permitido na sonda.");
  const key = process.env["ODDSPAPI_API_KEY"]?.trim();
  if (!key || key.length < 8) throw new Error("Adicione ODDSPAPI_API_KEY aos Secrets do Lovable.");
  const url = HOST + path + (path.includes("?") ? "&" : "?") + "apiKey=" + encodeURIComponent(key);
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch { throw new Error("OddsPapi indisponível ou demorou a responder."); }
  const body = (await response.text()).slice(0, 400_000);
  // Defensive: an error page must never echo the key back to the caller.
  return { status: response.status, body: body.split(key).join("<chave>") };
}
