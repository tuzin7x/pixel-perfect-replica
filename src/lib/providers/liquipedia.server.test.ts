import { afterEach, describe, expect, it, vi } from "vitest";
import { LiquipediaProvider, LIQUIPEDIA_USER_AGENT, liquipediaRetryAfter } from "./liquipedia.server";
const wiki = "{{Infobox team|name=Example}}{{Squad|status=active|{{Person|id=Alpha|joindate=2025-01-01}}}}";
const revision = (content = wiki) => ({ query: { pages: [{ pageid: 100, title: "Example", ns: 0, revisions: [{ revid: 9,
  timestamp: "2025-06-01T00:00:00Z", slots: { main: { contentmodel: "wikitext", content } } }] }] } });
const identities = { query: { pages: [{ pageid: 200, ns: 0, title: "Alpha" }] } };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
function gate() {
  return { rpc: vi.fn(async (name: string, _args: any) => ({ data: name === "acquire_liquipedia_request" ?
    { allowed: true, wait_ms: 0 } : { released: true }, error: null })) };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("official Liquipedia server provider", () => {
  it("queries pinned revisions and canonical identities with contact, gzip and mandatory shared gating", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(revision())).mockResolvedValueOnce(json(identities)); vi.stubGlobal("fetch", fetchMock);
    const db = gate(), provider = new LiquipediaProvider(db, { deadline: Date.now() + 20_000 });
    const s = await provider.fetchRosterHistory({ teamExternalId: "100" });
    expect(s).toMatchObject({ teamExternalId: "100", revisionId: "9", revisionAt: "2025-06-01T00:00:00Z", sourceId: "liquipedia",
      sourceUrl: "https://liquipedia.net/counterstrike/index.php?curid=100&oldid=9", parseStatus: "ok" });
    expect(s.entries[0]).toMatchObject({ playerExternalId: "200", joined: { date: "2025-01-01" } });
    expect(Date.parse(s.fetchedAt)).toBeGreaterThan(Date.parse(s.revisionAt));
    expect(s.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(provider.requests).toBe(2);
    for (const [url, opts] of fetchMock.mock.calls) {
      expect(new URL(url).origin + new URL(url).pathname).toBe("https://liquipedia.net/counterstrike/api.php");
      expect(new URL(url).searchParams.get("action")).toBe("query");
      expect(opts).toMatchObject({ redirect: "manual", headers: { "User-Agent": LIQUIPEDIA_USER_AGENT, "Accept-Encoding": "gzip" } });
    }
    expect(db.rpc.mock.calls.map(c => c[0])).toEqual(["acquire_liquipedia_request", "release_liquipedia_request", "acquire_liquipedia_request", "release_liquipedia_request"]);
    expect(db.rpc.mock.calls[0]![1].p_token).not.toBe(db.rpc.mock.calls[2]![1].p_token);
  });
  it("fails closed with no HTTP request if the shared gate is unavailable or in cooldown", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    for (const response of [{ data: null, error: new Error("missing migration") }, { data: { allowed: false, wait_ms: 60000 }, error: null }]) {
      await expect(new LiquipediaProvider({ rpc: vi.fn().mockResolvedValue(response) }, { deadline: Date.now() + 20_000 })
        .fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("refuses a redirect (manual mode, edge-safe) without importing data", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: "https://example.com/" } }));
    vi.stubGlobal("fetch", fetchMock);
    const db = gate();
    await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20_000 }).fetchRosterHistory({ teamExternalId: "100" }))
      .rejects.toThrow("redirecionamento");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls.map(c => c[0])).toEqual(["acquire_liquipedia_request", "release_liquipedia_request"]);
  });
  it("honors a 429 cooldown and never retries within the run", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("limited", { status: 429, headers: { "Retry-After": "120" } })); vi.stubGlobal("fetch", fetchMock);
    const db = gate();
    await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20_000 }).fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow("espera");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls[1]).toMatchObject(["release_liquipedia_request", { p_backoff_seconds: 120 }]);
    expect(liquipediaRetryAfter(new Date(Date.now() + 60000).toUTCString(), Date.now())).toBeGreaterThanOrEqual(59);
    expect(liquipediaRetryAfter(null, Date.now())).toBe(300);
    expect(liquipediaRetryAfter("172800", Date.now())).toBe(172800);
    expect(liquipediaRetryAfter("999999999999999", Date.now())).toBe(2147483647);
    expect(liquipediaRetryAfter("9".repeat(400), Date.now())).toBe(2147483647);
  });
  it("never attempts a challenge bypass or an HTML/parse fallback on denied access", async () => {
    const response = new Response("Verify you are human", { status: 403 }), cancel = vi.spyOn(response.body!, "cancel");
    const fetchMock = vi.fn().mockResolvedValue(response); vi.stubGlobal("fetch", fetchMock);
    const db = gate();
    await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20_000 }).fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow("recusou");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls[1]).toMatchObject(["release_liquipedia_request", { p_backoff_seconds: 86400 }]);
  });
  it("preserves Retry-After even in a 200 API error or if error-body cancellation fails", async () => {
    for (const response of [json({ error: { code: "maxlag" } }), new Response("limited", { status: 429 })]) {
      response.headers.set("Retry-After", "172800");
      if (response.status === 429) vi.spyOn(response.body!, "cancel").mockRejectedValue(new Error("cancel failed"));
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response)); const db = gate();
      await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20000 }).fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow();
      expect(db.rpc.mock.calls.at(-1)).toMatchObject(["release_liquipedia_request", { p_backoff_seconds: 172800 }]);
    }
  });
  it.each(["api_error", "html", "oversize", "timeout"])("does not interpret %s as empty roster success and always releases the gate", async kind => {
    const fetchMock = kind === "timeout" ? vi.fn().mockRejectedValue(new Error("timeout")) :
      vi.fn().mockResolvedValue(kind === "api_error" ? json({ error: { code: "maxlag" } }) : new Response(kind === "oversize" ? "x".repeat(2_000_001) : "<html>challenge</html>"));
    vi.stubGlobal("fetch", fetchMock); const db = gate();
    await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20_000 }).fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow();
    expect(db.rpc.mock.calls.at(-1)![0]).toBe("release_liquipedia_request");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("enforces a per-run request cap without leaking placeholder identities", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(revision())); vi.stubGlobal("fetch", fetchMock);
    const p = new LiquipediaProvider(gate(), { deadline: Date.now() + 20_000, maxRequests: 1 });
    await expect(p.fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow("Limite de requisições");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid IDs/User-Agents before touching network", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); const db = gate();
    expect(() => new LiquipediaProvider(db, { deadline: Date.now() + 20000, userAgent: "node-fetch" })).toThrow("User-Agent");
    await expect(new LiquipediaProvider(db, { deadline: Date.now() + 20000 }).fetchRosterHistory({ teamExternalId: "https://other.example" })).rejects.toThrow("ID");
    expect(db.rpc).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects missing/suppressed revisions and future knowledge", async () => {
    for (const data of [{ query: { pages: [{ pageid: 100, ns: 0, missing: true }] } },
      { query: { pages: [{ ...revision().query.pages[0], revisions: [{ revid: 9, timestamp: "2099-01-01T00:00:00Z", slots: { main: { contentmodel: "wikitext", content: wiki } } }] }] } }]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(data)));
      await expect(new LiquipediaProvider(gate(), { deadline: Date.now() + 20000 }).fetchRosterHistory({ teamExternalId: "100" })).rejects.toThrow("revisão");
    }
  });
});
