/**
 * The access-token mirror (performance v2, 2026-11-10): a cookie that only copies the SHORT
 * access token of the session kept in localStorage, so the server can render the first screen
 * of /painel and /partidas/<id> with the visitor's own RLS. These tests pin what may reach
 * the cookie, for how long, and what the server accepts back.
 */
import { describe, expect, it } from "vitest";
import {
  MIRROR_COOKIE, MIRROR_MAX_AGE_S, clearMirrorCookie, firstPaintTarget, looksLikeJwt, mirrorCookieString, readMirrorToken,
} from "./cookie";
import { clearSessionMirror, installSessionMirror, writeSessionMirror } from "./session-mirror";

const ACCESS = "eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9." + "a".repeat(120) + ".sig_-0123456789";
const REFRESH = "refresh-token-must-never-leave-local-storage";
const now = Date.parse("2026-11-10T15:00:00Z");
const session = { access_token: ACCESS, refresh_token: REFRESH, expires_at: now / 1000 + 3000, user: { id: "u1", email: "member@example.com" } };

describe("mirrorCookieString", () => {
  it("copies only the access token, for no longer than the token lives, Lax and Secure", () => {
    const c = mirrorCookieString(session, now, true);
    expect(c).toBe(`${MIRROR_COOKIE}=${ACCESS}; Max-Age=3000; Path=/; SameSite=Lax; Secure`);
    expect(c).not.toContain(REFRESH);
    expect(c).not.toContain("member@example.com");
  });

  it("never outlives one hour, whatever the session says", () => {
    const c = mirrorCookieString({ ...session, expires_at: now / 1000 + 86_400 }, now, true);
    expect(c).toContain(`Max-Age=${MIRROR_MAX_AGE_S};`);
    expect(mirrorCookieString({ access_token: ACCESS }, now, true)).toContain(`Max-Age=${MIRROR_MAX_AGE_S};`);
  });

  it("removes the cookie when there is no usable session", () => {
    const gone = clearMirrorCookie(true);
    expect(gone).toBe(`${MIRROR_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax; Secure`);
    expect(mirrorCookieString(null, now, true)).toBe(gone);
    expect(mirrorCookieString(undefined, now, true)).toBe(gone);
    expect(mirrorCookieString({ access_token: null }, now, true)).toBe(gone);
    // expired, malformed and oversized tokens are never written
    expect(mirrorCookieString({ ...session, expires_at: now / 1000 - 1 }, now, true)).toBe(gone);
    expect(mirrorCookieString({ ...session, access_token: "not a jwt" }, now, true)).toBe(gone);
    expect(mirrorCookieString({ ...session, access_token: "a." + "b".repeat(5000) + ".c" }, now, true)).toBe(gone);
    // a value that could smuggle another cookie attribute is refused
    expect(mirrorCookieString({ ...session, access_token: ACCESS + "; Domain=evil.example" }, now, true)).toBe(gone);
  });

  it("drops Secure only on plain http (local development)", () => {
    expect(mirrorCookieString(session, now, false)).toBe(`${MIRROR_COOKIE}=${ACCESS}; Max-Age=3000; Path=/; SameSite=Lax`);
  });
});

describe("readMirrorToken", () => {
  it("reads the token among other cookies", () => {
    expect(readMirrorToken(`a=1; ${MIRROR_COOKIE}=${ACCESS}; __cf_bm=x.y`)).toBe(ACCESS);
    expect(readMirrorToken(`${MIRROR_COOKIE}=${ACCESS}`)).toBe(ACCESS);
  });

  it("answers null for an absent, empty, malformed or duplicated cookie", () => {
    expect(readMirrorToken(null)).toBeNull();
    expect(readMirrorToken("")).toBeNull();
    expect(readMirrorToken("a=1; b=2")).toBeNull();
    expect(readMirrorToken(`${MIRROR_COOKIE}=`)).toBeNull();
    expect(readMirrorToken(`${MIRROR_COOKIE}=abc`)).toBeNull();
    expect(readMirrorToken(`x${MIRROR_COOKIE}=${ACCESS}`)).toBeNull();
    expect(readMirrorToken(`${MIRROR_COOKIE}=${ACCESS}; ${MIRROR_COOKIE}=${ACCESS}`)).toBeNull();
    expect(looksLikeJwt("a.b")).toBe(false);
  });
});

describe("firstPaintTarget", () => {
  it("covers only the Painel and a match page with a uuid", () => {
    expect(firstPaintTarget("/painel")).toEqual({ kind: "painel" });
    expect(firstPaintTarget("/partidas/eaa1bf14-19a0-46cf-9b6c-c128e4e2f40a")).toEqual({ kind: "match", matchId: "eaa1bf14-19a0-46cf-9b6c-c128e4e2f40a" });
    for (const p of ["/", "/auth", "/admin", "/painel/x", "/partidas", "/partidas/not-a-uuid", "/partidas/eaa1bf14-19a0-46cf-9b6c-c128e4e2f40a/x",
      "/bot-winrate", "/meus-palpites", "/api/public/ledger", "/_serverFn/abc"]) {
      expect(firstPaintTarget(p), p).toBeNull();
    }
  });
});

describe("session mirror in the browser", () => {
  const jar = () => {
    const writes: string[] = [];
    return { writes, target: { set cookie(v: string) { writes.push(v); }, get cookie() { return ""; } } };
  };

  it("follows the session: written on every auth event, removed on sign-out", async () => {
    const { writes, target } = jar();
    // The installed mirror reads the real clock, so this session expires relative to it (a
    // fixed date made the test pass only until that date).
    const live = { ...session, expires_at: Math.floor(Date.now() / 1000) + 3000 };
    let listener: (event: string, s: typeof session | null) => void = () => {};
    let unsubscribed = false;
    const auth = {
      getSession: async () => ({ data: { session: live } }),
      onAuthStateChange: (cb: typeof listener) => { listener = cb; return { data: { subscription: { unsubscribe: () => { unsubscribed = true; } } } }; },
    };
    const stop = installSessionMirror(auth, target);
    await new Promise((r) => setTimeout(r, 0));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain(`${MIRROR_COOKIE}=${ACCESS};`);
    listener("TOKEN_REFRESHED", { ...live, access_token: ACCESS + "x" });
    expect(writes[1]).toContain(`${MIRROR_COOKIE}=${ACCESS}x;`);
    // SIGNED_OUT removes it even if a stale session object came with the event
    listener("SIGNED_OUT", live);
    expect(writes[2]).toMatch(new RegExp(`^${MIRROR_COOKIE}=; Max-Age=0;`));
    for (const w of writes) expect(w).not.toContain(REFRESH);
    stop();
    expect(unsubscribed).toBe(true);
  });

  it("removes the cookie when the page boots without a session, and on the logout button", async () => {
    const { writes, target } = jar();
    installSessionMirror({
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    }, target);
    await new Promise((r) => setTimeout(r, 0));
    expect(writes).toEqual([clearMirrorCookie(false)]);
    clearSessionMirror(target);
    expect(writes[1]).toBe(clearMirrorCookie(false));
  });

  it("never throws when cookies are blocked", () => {
    const blocked = { set cookie(_: string) { throw new Error("blocked"); }, get cookie() { return ""; } };
    expect(() => writeSessionMirror(session, blocked, now)).not.toThrow();
    expect(() => clearSessionMirror(blocked)).not.toThrow();
  });
});
