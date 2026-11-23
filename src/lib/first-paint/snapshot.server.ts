/**
 * Server side of the first-paint mirror (see ./cookie.ts): for a GET document request of
 * /painel or /partidas/<id> that carries the mirror cookie, read what the first screen needs
 * with the VISITOR'S OWN access token, so the database (RLS) decides every row. Rules:
 *
 *  - reads only; the service role is never used here; nothing is written and nothing redirects;
 *  - the token is never trusted by itself: the identity comes from `auth.getClaims` (signature
 *    verified, same check as every server function) and every row comes through RLS with the
 *    same token; the `sub` read from the raw payload is only a filter value, discarded unless
 *    it equals the verified one;
 *  - all or nothing inside a time budget: no cookie, bad or expired token, a failed read, an RLS
 *    error or a slow database give `null`, and the page loads exactly as it did before
 *    (client-rendered);
 *  - the result is put in the per-request query cache and rendered to HTML; it is never
 *    serialised as data, and the token never leaves this module.
 */
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  readBoardMatches, readDataSources, readMatch, readMatchOpinion, readOpenOpinions, readRolesAndProfile, type Db,
} from "@/lib/board-readers";
import { firstPaintTarget, readMirrorToken, type FirstPaintTarget } from "./cookie";

/** Longer than this and the visitor is better served by the old path. */
export const FIRST_PAINT_BUDGET_MS = 800;

export type FirstPaintSeed = { key: readonly unknown[]; data: unknown };
export type FirstPaintSnapshot = { target: FirstPaintTarget; seeds: FirstPaintSeed[] };

export type VerifiedUser = { sub: string; email: string };

export type SnapshotDeps = {
  env?: { url: string | undefined; key: string | undefined };
  /** Per-request client whose every request carries `token` as the bearer. */
  createDb?: (url: string, key: string, token: string) => Db;
  /** Signature-verified identity of `token`, or null. */
  verify?: (db: Db, token: string) => Promise<VerifiedUser | null>;
  budgetMs?: number;
  now?: () => number;
};

/** Top-level GET navigation only: no POST, no fetch/XHR, no iframe, no prefetch. */
export function isDocumentGet(request: Request): boolean {
  if (request.method !== "GET") return false;
  const h = request.headers;
  const dest = h.get("sec-fetch-dest");
  if (dest && dest !== "document") return false;
  const mode = h.get("sec-fetch-mode");
  if (mode && mode !== "navigate") return false;
  if (/prefetch|prerender/i.test(h.get("sec-purpose") ?? h.get("purpose") ?? "")) return false;
  return true;
}

/** The mirrored token of a request that may get a server-rendered first paint, with its target. */
export function firstPaintRequest(request: Request): { target: FirstPaintTarget; token: string } | null {
  if (!isDocumentGet(request)) return null;
  let pathname: string;
  try { pathname = new URL(request.url).pathname; } catch { return null; }
  const target = firstPaintTarget(pathname);
  if (!target) return null;
  const token = readMirrorToken(request.headers.get("cookie"));
  return token ? { target, token } : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `sub` as written in the token payload. NOT verified: only a filter value (see header). */
export function unverifiedSub(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const sub = (JSON.parse(json) as { sub?: unknown }).sub;
    return typeof sub === "string" && UUID.test(sub) ? sub : null;
  } catch { return null; }
}

const isNewApiKey = (key: string) => key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");

/** Same header handling as the generated server-function client (auth-middleware.ts). */
function defaultCreateDb(url: string, key: string, token: string): Db {
  const withKey: typeof fetch = (input, init) => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
    if (isNewApiKey(key) && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
  return createClient<Database>(url, key, {
    global: { fetch: withKey, headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function defaultVerify(db: Db, token: string): Promise<VerifiedUser | null> {
  const { data, error } = await db.auth.getClaims(token);
  const claims = data?.claims as { sub?: unknown; email?: unknown } | undefined;
  if (error || !claims || typeof claims.sub !== "string" || !claims.sub) return null;
  return { sub: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
}

/**
 * The seeds of the first screen, or null (then nothing changes for the visitor). Never throws.
 */
export async function loadFirstPaintSnapshot(request: Request, deps: SnapshotDeps = {}): Promise<FirstPaintSnapshot | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abort = new AbortController();
  try {
    const wanted = firstPaintRequest(request);
    if (!wanted) return null;
    const { target, token } = wanted;
    const env = deps.env ?? { url: process.env["SUPABASE_URL"], key: process.env["SUPABASE_PUBLISHABLE_KEY"] };
    if (!env.url || !env.key) return null;
    const hint = unverifiedSub(token);
    if (!hint) return null;
    const db = (deps.createDb ?? defaultCreateDb)(env.url, env.key, token);
    const now = (deps.now ?? Date.now)();
    const signal = abort.signal;

    const work = (async (): Promise<FirstPaintSnapshot | null> => {
      const identity = (deps.verify ?? defaultVerify)(db, token);
      const own = readRolesAndProfile(db, hint, signal);
      const page: Promise<FirstPaintSeed[] | null> = target.kind === "painel"
        ? Promise.all([readBoardMatches(db, signal), readDataSources(db, signal), readOpenOpinions(db, now, signal)])
          .then(([matches, sources, opinions]): FirstPaintSeed[] => [
            { key: ["matches"], data: matches },
            { key: ["data_sources"], data: sources },
            { key: ["open_opinions_v1"], data: opinions },
          ])
        : Promise.all([readMatch(db, target.matchId, signal), readMatchOpinion(db, target.matchId, signal)])
          .then(([match, opinion]): FirstPaintSeed[] | null => match ? [
            { key: ["match", target.matchId], data: match },
            { key: ["match_opinion_v1", target.matchId], data: opinion },
          ] : null);
      const [user, mine, seeds] = await Promise.all([identity, own, page]);
      // The filter value must be the verified identity, and the caller's own rows must have come
      // back without an RLS/JWT error; otherwise nothing is rendered on the server.
      if (!user || user.sub !== hint || mine.rolesError || mine.profileError || !seeds) return null;
      if (mine.profile && mine.profile.id !== user.sub) return null;
      const me = {
        id: user.sub,
        email: user.email,
        isAdmin: (mine.roles ?? []).some((r) => r.role === "admin" || r.role === "moderator" || r.role === "owner"),
      isOwner: (mine.roles ?? []).some((r) => r.role === "owner"),
      /** Owner or admin (not moderator): sees Administração and grants moderator. */
      canAdministrate: (mine.roles ?? []).some((r) => r.role === "owner" || r.role === "admin"),
        profile: mine.profile,
      };
      return { target, seeds: [{ key: ["me"], data: me }, ...seeds] };
    })();
    // A read that fails after the budget must not surface as an unhandled rejection.
    work.catch(() => null);
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => { abort.abort(); resolve(null); }, deps.budgetMs ?? FIRST_PAINT_BUDGET_MS);
    });
    return await Promise.race([work, late]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * HTML answered to a request that carried the mirror cookie may contain the member's data, so it
 * must never be stored by a shared cache nor reused for another visitor. Applied in `server.ts`
 * to every such document response, whether or not the snapshot succeeded.
 */
export function withMemberCacheHeaders(request: Request, response: Response): Response {
  if (!firstPaintRequest(request)) return response;
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  const vary = headers.get("Vary");
  if (!vary) headers.set("Vary", "Cookie");
  else if (!/(^|,)\s*(cookie|\*)\s*(,|$)/i.test(vary)) headers.set("Vary", vary + ", Cookie");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
