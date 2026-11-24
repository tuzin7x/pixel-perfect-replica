import { describe, expect, it } from "vitest";
import { readFlags, setFlag, summarizeRuns } from "./ops-control.server";

const db = (rows: { key: string; enabled: boolean }[] | null, error: unknown = null) => ({
  from: () => ({ select: async () => ({ data: rows, error }), update: () => ({ eq: async () => ({ error: null }) }), insert: async () => ({ error: null }) }),
});

describe("ops control (seção 15)", () => {
  it("reads switches with safe defaults (real trading off when the read fails)", async () => {
    const d = await readFlags(db(null, { message: "x" }));
    expect(d.integrity_recorder).toBe(true);
    expect(d.real_trading).toBe(false);
    expect(d.copytrade_real).toBe(false);
    const f = await readFlags(db([{ key: "copytrade_sim", enabled: false }, { key: "real_trading", enabled: true }]));
    expect(f.copytrade_sim).toBe(false);
    expect(f.real_trading).toBe(true);
  });
  it("refuses to enable real trading before the wallet secrets exist", async () => {
    await expect(setFlag(db([]), "u", "real_trading", true)).rejects.toThrow(/servidor de Estocolmo|POLYMARKET_PRIVATE_KEY/); // executor vps by default since 2026-11-24
  });
  it("summarizes the collector's runs, counting HTTP 429", () => {
    const s = summarizeRuns([
      { run_started_at: "", duration_ms: 1000, error_count: 0, trades_inserted: 5, metadata: { requestCount: 8, issues: [] } },
      { run_started_at: "", duration_ms: 3000, error_count: 2, trades_inserted: 0, metadata: { requestCount: 3, issues: ["HTTP 429 at /v2/trades", "429"] } },
    ]);
    expect(s).toMatchObject({ runs: 2, requests: 11, rate429: 2, errors: 2, errorRuns: 1, inserted: 5, medianDurationMs: 3000 });
  });
});
