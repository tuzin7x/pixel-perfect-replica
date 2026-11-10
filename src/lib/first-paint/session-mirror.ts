/**
 * Browser side of the first-paint mirror (see ./cookie.ts): every time the Supabase session
 * changes, the access token is copied to the mirror cookie; without a session (logout, expired
 * refresh, another tab signed out) the cookie is removed. Failures are silent: the cookie is an
 * optimisation, the page works exactly the same without it.
 */
import { clearMirrorCookie, mirrorCookieString, type MirrorSession } from "./cookie";

type CookieJar = { cookie: string };

const isSecure = (): boolean => typeof location !== "undefined" && location.protocol === "https:";
const jarOf = (jar?: CookieJar): CookieJar | null => jar ?? (typeof document === "undefined" ? null : document);

/** Copies (or removes) the mirror for `session`. Never throws. */
export function writeSessionMirror(session: MirrorSession, jar?: CookieJar, nowMs: number = Date.now()): void {
  try {
    const target = jarOf(jar);
    if (target) target.cookie = mirrorCookieString(session, nowMs, isSecure());
  } catch { /* cookies blocked: stay on the client-rendered path */ }
}

/** Removes the mirror right away (logout button), before the sign-out round trip finishes. */
export function clearSessionMirror(jar?: CookieJar): void {
  try {
    const target = jarOf(jar);
    if (target) target.cookie = clearMirrorCookie(isSecure());
  } catch { /* cookies blocked */ }
}

type AuthLike = {
  getSession: () => Promise<{ data: { session: MirrorSession } }>;
  onAuthStateChange: (cb: (event: string, session: MirrorSession) => void) => { data: { subscription: { unsubscribe: () => void } } };
};

/**
 * Keeps the mirror equal to the session for as long as the page lives. Every auth event carries
 * the current session (null on SIGNED_OUT), so the cookie always follows localStorage, never the
 * other way round. Returns the unsubscribe function.
 */
export function installSessionMirror(auth: AuthLike, jar?: CookieJar): () => void {
  const { data } = auth.onAuthStateChange((event, session) => {
    writeSessionMirror(event === "SIGNED_OUT" ? null : session, jar);
  });
  void auth.getSession().then(({ data: d }) => writeSessionMirror(d.session, jar), () => { /* keep whatever is there */ });
  return () => data.subscription.unsubscribe();
}
