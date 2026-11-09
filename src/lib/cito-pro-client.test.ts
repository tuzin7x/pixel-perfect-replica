import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { citoProCounters, citoProRequest, citoProVeto, citoUpcomingForLinking, resetCitoProState } from "./cito.server";
import { runCitoLink, runCitoProCollector } from "./cito-collector.server";

const KEY = "test-key-not-real";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const health = (remaining: number, tier = "PRO") => json({ status: "healthy", tier, rateLimit: { monthly: { limit: 250000, remaining, resetsAt: "2026-12-01T00:00:00Z" } } });

/** Chainable fake Supabase client that records every table touched. */
function fakeDb(rows: Record<string, unknown[]> = {}) {
  const touched: string[] = [];
  const chain = (table: string): any => {
    const result = { data: rows[table] ?? [], error: null, count: 0 };
    const p: any = new Proxy(() => p, {
      get: (_t, k) => (k === "then" ? (res: (v: unknown) => void) => res(result) : () => p),
      apply: () => p,
    });
    return p;
  };
  return { touched, db: { from: (t: string) => { touched.push(t); return chain(t); } } };
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  resetCitoProState();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("CITO_API_KEY", KEY);
  vi.stubEnv("CITO_PRO_ENABLED", "");
  vi.stubEnv("CITO_LINK_DISABLED", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("flag off: no Pro call leaves", () => {
  it("refuses every Pro endpoint before any fetch", async () => {
    await expect(citoProVeto("cs2-match-1")).rejects.toMatchObject({ code: "pro_disabled" });
    await expect(citoProRequest("/cs2/matches/cs2-match-1/odds", { reserve: 100 })).rejects.toMatchObject({ code: "pro_disabled" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("the Pro collector neither reads the database nor calls Cito", async () => {
    const { db, touched } = fakeDb();
    expect(await runCitoProCollector(db)).toBe("desligado");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(touched).toEqual([]);
  });
  it("the free link job waits a day between reads and never calls Cito meanwhile", async () => {
    const { db } = fakeDb({ data_sync_logs: [{ started_at: new Date(Date.now() - 2 * 3600_000).toISOString(), status: "success", details: {} }] });
    expect(await runCitoLink(db)).toBe("aguardando");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("the link job can be switched off and needs a key", async () => {
    const { db } = fakeDb();
    vi.stubEnv("CITO_LINK_DISABLED", "1");
    expect(await runCitoLink(db)).toContain("desligado");
    vi.stubEnv("CITO_LINK_DISABLED", "");
    vi.stubEnv("CITO_API_KEY", "");
    expect(await runCitoLink(db)).toBe("sem_chave");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("the link job stops itself below 20 monthly requests (only the free /health is called)", async () => {
    fetchMock.mockResolvedValueOnce(health(19, "FREE"));
    await expect(citoUpcomingForLinking({ reserve: 20 })).rejects.toMatchObject({ code: "quota_reserve" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://api.citoapi.com/api/v1/health");
  });
});

describe("flag on: rate limit, backoff and quota", () => {
  beforeEach(() => vi.stubEnv("CITO_PRO_ENABLED", "true"));
  const noSleep = async () => undefined;

  it("sends the key only in the header and counts quota from the response headers", async () => {
    fetchMock.mockResolvedValueOnce(health(5000));
    const api = vi.fn().mockResolvedValue(json({ success: true, data: { matchId: "cs2-match-1" } }, 200, { "X-RateLimit-Monthly-Remaining": "4999", "X-Cito-Tier": "PRO" }));
    const r = await citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch });
    expect(String(api.mock.calls[0]![0])).toBe("https://api.citoapi.com/api/v1/cs2/matches/cs2-match-1/veto");
    expect(r.sourceUrl).not.toContain(KEY);
    expect(r.quota.monthlyRemaining).toBe(4999);
    expect(citoProCounters().requests).toBe(1);
  });
  it("a 429 pauses until Retry-After and the next call sends nothing", async () => {
    fetchMock.mockResolvedValueOnce(health(5000));
    const api = vi.fn().mockResolvedValue(json({ success: false, error: { code: "RATE_LIMIT_EXCEEDED" } }, 429, { "Retry-After": "120" }));
    await expect(citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch, sleep: noSleep })).rejects.toMatchObject({ code: "rate_limited" });
    await expect(citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch })).rejects.toMatchObject({ code: "paused" });
    expect(api).toHaveBeenCalledTimes(1);
  });
  it("retries a 5xx once after a backoff, then gives up", async () => {
    fetchMock.mockResolvedValueOnce(health(5000));
    const sleep = vi.fn(async () => undefined);
    const api = vi.fn().mockResolvedValue(json({}, 502));
    await expect(citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch, sleep })).rejects.toMatchObject({ code: "http_502" });
    expect(api).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1_000);
  });
  it("pauses automatic Pro collection below the 100-request reserve (kept rule)", async () => {
    fetchMock.mockResolvedValueOnce(health(99));
    const api = vi.fn();
    await expect(citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch })).rejects.toMatchObject({ code: "quota_reserve" });
    expect(api).not.toHaveBeenCalled();
  });
  it("a plan refusal surfaces Cito's error code", async () => {
    fetchMock.mockResolvedValueOnce(health(5000));
    const api = vi.fn().mockResolvedValue(json({ success: false, error: { code: "ODDS_ACCESS_REQUIRED" } }, 403));
    await expect(citoProVeto("cs2-match-1", { fetchImpl: api as unknown as typeof fetch })).rejects.toMatchObject({ code: "ODDS_ACCESS_REQUIRED" });
  });
  it("never builds a path from an unvalidated id", async () => {
    await expect(citoProVeto("cs2-match-1/../../x")).rejects.toMatchObject({ code: "bad_id" });
    await expect(citoProRequest("/cs2/../health", { reserve: 0 })).rejects.toMatchObject({ code: "bad_path" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("the collector waits for a Pro plan on a free key (only /health is called)", async () => {
    fetchMock.mockResolvedValueOnce(health(79, "FREE"));
    const { db, touched } = fakeDb();
    expect(await runCitoProCollector(db)).toBe("aguardando_plano (FREE)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(touched).toEqual([]);
  });
});
