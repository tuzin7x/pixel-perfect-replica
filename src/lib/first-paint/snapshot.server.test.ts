/**
 * Server side of the first paint (performance v2, 2026-11-10). What these tests pin:
 *  - a request without the mirror cookie never touches the database (no member data in HTML);
 *  - only a top-level GET of /painel or /partidas/<uuid> is served;
 *  - every failure (unverified token, another user's id, RLS error, slow database, missing
 *    fixture, missing environment) answers null, i.e. the old client-rendered path;
 *  - the reads go through the visitor's own token (never the service role);
 *  - a document answered to a request with the cookie is `private, no-store`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "@/test/fake-postgrest";
import { MIRROR_COOKIE } from "./cookie";
import {
  FIRST_PAINT_BUDGET_MS, firstPaintRequest, isDocumentGet, loadFirstPaintSnapshot, unverifiedSub, withMemberCacheHeaders,
  type SnapshotDeps,
} from "./snapshot.server";

const USER = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const MATCH = "eaa1bf14-19a0-46cf-9b6c-c128e4e2f40a";
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const tokenFor = (sub: string) => `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 1_900_000_000, pad: "x".repeat(40) })}.c2lnbmF0dXJl`;
const TOKEN = tokenFor(USER);
const NOW = Date.parse("2026-11-10T15:00:00Z");

const doc = (path: string, init: { cookie?: string | null; method?: string; headers?: Record<string, string> } = {}) =>
  new Request("https://site.example" + path, {
    method: init.method ?? "GET",
    headers: {
      "sec-fetch-dest": "document", "sec-fetch-mode": "navigate",
      ...(init.cookie === null ? {} : { cookie: init.cookie ?? `${MIRROR_COOKIE}=${TOKEN}` }),
      ...init.headers,
    },
  });

const tables = () => ({
  matches: [
    { id: MATCH, status: "upcoming", scheduled_at: "2026-11-10T18:00:00Z", team1_id: "t1", team2_id: "t2" },
    { id: "0b0b0b0b-19a0-46cf-9b6c-c128e4e2f40a", status: "finished", scheduled_at: "2026-11-09T18:00:00Z", team1_id: "t1", team2_id: "t3" },
  ],
  data_sources: [{ id: "pandascore", priority: 1, status: "connected" }],
  pregame_opinions: [
    { match_id: MATCH, team1_id: "t1", team2_id: "t2", picked_team_id: "t2", scheduled_at: "2026-11-10T18:00:00Z",
      recorded_at: "2026-11-09T18:03:11Z", kind: "recorded_model", basis: "model", outcome: "pending", probability1: 0.306 },
    { match_id: "old", team1_id: "t1", team2_id: "t3", picked_team_id: "t1", scheduled_at: "2026-11-01T18:00:00Z",
      recorded_at: "2026-10-31T18:00:00Z", kind: "recorded_model", basis: "model", outcome: "pending", probability1: 0.7 },
  ],
  user_roles: [{ user_id: USER, role: "member" }, { user_id: OTHER, role: "admin" }],
  profiles: [{ id: USER, timezone: "America/Sao_Paulo", display_name: null, preferences: {} }, { id: OTHER, timezone: "UTC" }],
});

function deps(over: Partial<SnapshotDeps> = {}) {
  const { db, calls } = fakeDb(tables());
  const createDb = vi.fn((_url: string, _key: string, _token: string) => db);
  const verify = vi.fn(async () => ({ sub: USER, email: "member@example.com" }));
  const d: SnapshotDeps = { env: { url: "https://db.example", key: "sb_publishable_x" }, createDb, verify, now: () => NOW, ...over };
  return { d, calls, createDb, verify };
}

describe("which requests may get a server-rendered first paint", () => {
  it("a request without the cookie never reaches the database", async () => {
    for (const path of ["/painel", `/partidas/${MATCH}`]) {
      const { d, calls, createDb, verify } = deps();
      expect(firstPaintRequest(doc(path, { cookie: null }))).toBeNull();
      expect(await loadFirstPaintSnapshot(doc(path, { cookie: null }), d)).toBeNull();
      expect(await loadFirstPaintSnapshot(doc(path, { cookie: "other=1; theme=dark" }), d)).toBeNull();
      expect(await loadFirstPaintSnapshot(doc(path, { cookie: `${MIRROR_COOKIE}=garbage` }), d)).toBeNull();
      expect(createDb).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
      expect(calls).toEqual({});
    }
  });

  it("only top-level GET navigations of the two pages", async () => {
    expect(isDocumentGet(doc("/painel"))).toBe(true);
    // no Sec-Fetch headers at all (old browser): still a plain GET
    expect(isDocumentGet(new Request("https://site.example/painel"))).toBe(true);
    const refused = [
      doc("/painel", { method: "POST" }),
      doc("/painel", { headers: { "sec-fetch-dest": "iframe" } }),
      doc("/painel", { headers: { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" } }),
      doc("/painel", { headers: { "sec-purpose": "prefetch" } }),
      doc("/bot-winrate"), doc("/admin"), doc("/"), doc("/partidas/not-a-uuid"), doc("/_serverFn/abc"), doc("/api/public/ledger"),
    ];
    for (const request of refused) {
      const { d, createDb } = deps();
      expect(await loadFirstPaintSnapshot(request, d), request.method + " " + request.url).toBeNull();
      expect(createDb).not.toHaveBeenCalled();
    }
  });
});

describe("loadFirstPaintSnapshot", () => {
  it("Painel: seeds the member, the board, the sources and the pending ledger picks, read with the visitor's token", async () => {
    const { d, createDb, calls } = deps();
    const snap = await loadFirstPaintSnapshot(doc("/painel"), d);
    expect(createDb).toHaveBeenCalledTimes(1);
    expect(createDb).toHaveBeenCalledWith("https://db.example", "sb_publishable_x", TOKEN);
    expect(snap?.target).toEqual({ kind: "painel" });
    const byKey = new Map(snap!.seeds.map((s) => [JSON.stringify(s.key), s.data as any]));
    expect([...byKey.keys()]).toEqual(['["me"]', '["matches"]', '["data_sources"]', '["open_opinions_v1"]']);
    // Only the caller's own role and profile: the other user's admin role is never used.
    expect(byKey.get('["me"]')).toMatchObject({ id: USER, email: "member@example.com", isAdmin: false, profile: { id: USER, timezone: "America/Sao_Paulo" } });
    // Same board read as the browser: open fixtures only.
    expect(byKey.get('["matches"]').map((m: any) => m.id)).toEqual([MATCH]);
    // Pending ledger rows of the recent window, by fixture; the stale one (kickoff 9 days ago) is out.
    expect(Object.keys(byKey.get('["open_opinions_v1"]'))).toEqual([MATCH]);
    expect(byKey.get('["open_opinions_v1"]')[MATCH]).toMatchObject({ picked_team_id: "t2", outcome: "pending", inputs: { probability1: 0.306 } });
    expect(calls).toMatchObject({ matches: 1, data_sources: 1, pregame_opinions: 1, user_roles: 1, profiles: 1 });
  });

  it("match page: seeds the fixture and its ledger row under the keys the page reads", async () => {
    const { d } = deps();
    const snap = await loadFirstPaintSnapshot(doc(`/partidas/${MATCH}`), d);
    expect(snap?.target).toEqual({ kind: "match", matchId: MATCH });
    expect(snap!.seeds.map((s) => JSON.stringify(s.key))).toEqual(['["me"]', `["match","${MATCH}"]`, `["match_opinion_v1","${MATCH}"]`]);
    expect(snap!.seeds[1]!.data).toMatchObject({ id: MATCH });
    expect(snap!.seeds[2]!.data).toMatchObject({ match_id: MATCH, basis: "model" });
  });

  it("falls back (null) when the token is not verified or belongs to someone else", async () => {
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ verify: async () => null }).d)).toBeNull();
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ verify: async () => { throw new Error("auth down"); } }).d)).toBeNull();
    // The payload names one user, the verified identity is another: nothing is rendered.
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ verify: async () => ({ sub: OTHER, email: "" }) }).d)).toBeNull();
    // The same with NO profile row to give the mismatch away: the payload names a user who has
    // an admin role and no profile, the verified identity is the member. The named user's rows
    // must never be attached to the verified id (here it would make the member an admin).
    const noProfile = tables();
    noProfile.profiles = noProfile.profiles.filter((p) => p.id !== OTHER);
    const named = deps({ createDb: () => fakeDb(noProfile).db });
    expect(await loadFirstPaintSnapshot(doc("/painel", { cookie: `${MIRROR_COOKIE}=${tokenFor(OTHER)}` }), named.d)).toBeNull();
    expect(named.verify).toHaveBeenCalledTimes(1);
    // ...and the reverse: the payload names a member without a profile row, the verified identity
    // is someone else.
    const bare = tables();
    bare.profiles = [];
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: () => fakeDb(bare).db, verify: async () => ({ sub: OTHER, email: "" }) }).d)).toBeNull();
    // Control: a member without a profile row whose token IS the verified one is served.
    const served = await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: () => fakeDb(bare).db }).d);
    expect(served?.seeds[0]).toEqual({ key: ["me"], data: { id: USER, email: "member@example.com", isAdmin: false, isOwner: false, canAdministrate: false, profile: null } });
    // A read that answers a profile row that is not the verified user's (a filter ignored
    // somewhere below this module) is refused as well, whatever the token says.
    const wrongRow = () => {
      const { db } = fakeDb(tables());
      return { from: (t: string) => {
        const b = db.from(t);
        if (t === "profiles") b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: { id: OTHER, timezone: "UTC" }, error: null }).then(res, rej);
        return b;
      } } as any;
    };
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: wrongRow }).d)).toBeNull();
    // A token whose payload has no usable `sub` is refused before any read.
    const bad = deps();
    expect(await loadFirstPaintSnapshot(doc("/painel", { cookie: `${MIRROR_COOKIE}=${b64({ alg: "ES256" })}.${b64({ role: "anon", pad: "x".repeat(40) })}.c2ln` }), bad.d)).toBeNull();
    expect(bad.createDb).not.toHaveBeenCalled();
    expect(unverifiedSub(TOKEN)).toBe(USER);
    expect(unverifiedSub("a.b.c")).toBeNull();
  });

  it("falls back (null) on an RLS / database error, a missing fixture or missing environment", async () => {
    const rlsError = { code: "PGRST301", message: "JWT expired" };
    const failing = (table: string) => {
      const { db } = fakeDb(tables());
      return { from: (t: string) => {
        const b = db.from(t);
        if (t === table) b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: null, error: rlsError }).then(res, rej);
        return b;
      } } as any;
    };
    for (const table of ["matches", "data_sources", "pregame_opinions", "user_roles", "profiles"]) {
      expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: () => failing(table) }).d), table).toBeNull();
    }
    expect(await loadFirstPaintSnapshot(doc(`/partidas/${MATCH}`), deps({ createDb: () => failing("matches") }).d)).toBeNull();
    expect(await loadFirstPaintSnapshot(doc("/partidas/00000000-0000-4000-8000-000000000000"), deps().d)).toBeNull();
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ env: { url: undefined, key: "k" } }).d)).toBeNull();
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: () => { throw new Error("boom"); } }).d)).toBeNull();
  });

  it("falls back (null) when the database is slower than the budget, without waiting for it", async () => {
    expect(FIRST_PAINT_BUDGET_MS).toBeLessThanOrEqual(800);
    const slow = () => {
      const { db } = fakeDb(tables());
      return { from: (t: string) => {
        const b = db.from(t);
        b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => new Promise((r) => setTimeout(() => r({ data: [], error: null }), 400)).then(res, rej);
        return b;
      } } as any;
    };
    const started = Date.now();
    expect(await loadFirstPaintSnapshot(doc("/painel"), deps({ createDb: slow, budgetMs: 40 }).d)).toBeNull();
    expect(Date.now() - started).toBeLessThan(300);
  });

  it("reads through the visitor's token only: no service role, no write, no redirect in the module", () => {
    for (const file of ["snapshot.server.ts", "prepare.server.ts", "prepare.ts", "server-view.tsx", "store.ts", "../board-readers.ts"]) {
      const src = readFileSync(resolve(__dirname, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(src, file).not.toMatch(/client\.server|supabaseAdmin|SERVICE_ROLE|service_role/);
      expect(src, file).not.toMatch(/\.(insert|update|upsert|rpc)\(|\.delete\(\s*\)/);
      expect(src, file).not.toMatch(/redirect\(|Set-Cookie|setCookie/i);
    }
  });
});

describe("withMemberCacheHeaders", () => {
  const html = () => new Response("<html>member</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8", vary: "Accept-Encoding" } });

  it("marks the document of a request that carried the cookie private and never stored", async () => {
    for (const path of ["/painel", `/partidas/${MATCH}`]) {
      const out = withMemberCacheHeaders(doc(path), html());
      expect(out.headers.get("cache-control")).toBe("private, no-store");
      expect(out.headers.get("vary")).toBe("Accept-Encoding, Cookie");
      expect(out.status).toBe(200);
      expect(out.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(await out.text()).toBe("<html>member</html>");
    }
    expect(withMemberCacheHeaders(doc("/painel"), new Response("x")).headers.get("vary")).toBe("Cookie");
  });

  it("leaves every other response exactly as it was", () => {
    const untouched = [doc("/painel", { cookie: null }), doc("/", {}), doc("/bot-winrate"), doc("/painel", { method: "POST" }),
      doc("/_serverFn/abc"), doc("/painel", { headers: { "sec-fetch-dest": "iframe" } })];
    for (const request of untouched) {
      const response = html();
      expect(withMemberCacheHeaders(request, response)).toBe(response);
      expect(response.headers.get("cache-control")).toBeNull();
    }
  });
});
