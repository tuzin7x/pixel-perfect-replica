import { describe, expect, it } from "vitest";
import { readFlags, setFlag, summarizeRuns } from "./ops-control.server";

const db = (rows: { key: string; enabled: boolean }[] | null, error: unknown = null) => ({
  from: () => ({ select: async () => ({ data: rows, error }), update: () => ({ eq: async () => ({ error: null }) }), insert: async () => ({ error: null }) }),
});

describe("ops control (seção 15)", () => {
  it("reads switches with safe defaults and never reports real trading on", async () => {
    expect((await readFlags(db(null, { message: "x" }))).integrity_recorder).toBe(true);
    const f = await readFlags(db([{ key: "copytrade_sim", enabled: false }, { key: "real_trading", enabled: true }]));
    expect(f.copytrade_sim).toBe(false);
    expect(f.real_trading).toBe(false);
  });
  it("refuses to enable real trading", async () => {
    await expect(setFlag(db([]), "u", "real_trading", true)).rejects.toThrow(/não podem ser ligadas/);
  });
  it("summarizes the collector's runs, counting HTTP 429", () => {
    const s = summarizeRuns([
      { run_started_at: "", duration_ms: 1000, error_count: 0, trades_inserted: 5, metadata: { requestCount: 8, issues: [] } },
      { run_started_at: "", duration_ms: 3000, error_count: 2, trades_inserted: 0, metadata: { requestCount: 3, issues: ["HTTP 429 at /v2/trades", "429"] } },
    ]);
    expect(s).toMatchObject({ runs: 2, requests: 11, rate429: 2, errors: 2, errorRuns: 1, inserted: 5, medianDurationMs: 3000 });
  });
});
