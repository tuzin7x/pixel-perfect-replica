/**
 * Server-rendered first paint of /painel and /partidas/<id> (performance v2, 2026-11-10).
 *
 * The login does NOT change: the Supabase session in localStorage stays the truth. The
 * browser only MIRRORS the short-lived access token (never the refresh token) into a cookie,
 * so the server can read, with the visitor's own RLS, what the first screen needs and send it
 * as HTML. The cookie is used for nothing else: server functions and writes still require the
 * Authorization header, the server never redirects on it and never reads claims from it.
 *
 * Pure helpers shared by the browser (write/clear) and the server (read).
 */
export const MIRROR_COOKIE = "sb-7x-at";
/** Never longer than the access token itself (Supabase default: 1 h). */
export const MIRROR_MAX_AGE_S = 3600;
/** Browsers drop cookies above ~4 KB (name + value + attributes). */
const MAX_TOKEN_CHARS = 3800;

export type MirrorSession = { access_token?: string | null; expires_at?: number | null } | null | undefined;

/** Shape only (three base64url parts). The signature is verified by the database API, never here. */
export function looksLikeJwt(token: string | null | undefined): token is string {
  return typeof token === "string" && token.length >= 40 && token.length <= MAX_TOKEN_CHARS &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

const attributes = (secure: boolean) => "; Path=/; SameSite=Lax" + (secure ? "; Secure" : "");

/** `document.cookie` string that removes the mirror. */
export const clearMirrorCookie = (secure: boolean): string =>
  `${MIRROR_COOKIE}=; Max-Age=0${attributes(secure)}`;

/**
 * `document.cookie` string for the current session: the access token with a Max-Age no longer
 * than the token's own remaining life, or the removal string when there is no usable session.
 * Only `access_token` and `expires_at` are read; the refresh token never reaches a cookie.
 */
export function mirrorCookieString(session: MirrorSession, nowMs: number, secure: boolean): string {
  const token = session?.access_token;
  if (!looksLikeJwt(token)) return clearMirrorCookie(secure);
  const expiresAt = typeof session?.expires_at === "number" ? session.expires_at : null;
  const left = expiresAt === null ? MIRROR_MAX_AGE_S : Math.floor(expiresAt - nowMs / 1000);
  const maxAge = Math.min(MIRROR_MAX_AGE_S, left);
  if (!(maxAge > 0)) return clearMirrorCookie(secure);
  return `${MIRROR_COOKIE}=${token}; Max-Age=${maxAge}${attributes(secure)}`;
}

/** The mirrored token of a request's Cookie header, or null (absent, malformed, duplicated). */
export function readMirrorToken(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  let found: string | null = null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== MIRROR_COOKIE) continue;
    // Two cookies with this name is not something the app writes: refuse both.
    if (found !== null) return null;
    found = part.slice(eq + 1).trim();
  }
  return looksLikeJwt(found) ? found : null;
}

export type FirstPaintTarget = { kind: "painel" } | { kind: "match"; matchId: string };

const MATCH_PATH = /^\/partidas\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/** The only two pages whose first screen is server-rendered; anything else is null. */
export function firstPaintTarget(pathname: string): FirstPaintTarget | null {
  if (pathname === "/painel" || pathname === "/painel/") return { kind: "painel" };
  const m = MATCH_PATH.exec(pathname);
  return m ? { kind: "match", matchId: m[1]! } : null;
}
