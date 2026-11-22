import { describe, expect, it } from "vitest";
import { parseTerminalClobHistory, validateTerminalMarketTimelineRequest } from "./terminal-market-timeline.server";

const conditionId = "0x" + "a".repeat(64);
const tokenId = "12345678901234567890";

describe("on-demand CLOB history", () => {
  it("requires a matching valid token identity and a reasonable operation time", () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    expect(validateTerminalMarketTimelineRequest({ conditionId, tokenId, at }))
      .toEqual({ conditionId, tokenId, at });
    expect(() => validateTerminalMarketTimelineRequest({ conditionId, tokenId: "bad", at })).toThrow();
    expect(() => validateTerminalMarketTimelineRequest({ conditionId, tokenId, at: "bad" })).toThrow();
    expect(() => validateTerminalMarketTimelineRequest({
      conditionId, tokenId, at: new Date(Date.now() + 60 * 60_000).toISOString(),
    })).toThrow();
  });

  it("removes invalid/synthetic data, deduplicates and sorts true observation timestamps", () => {
    const lo = 1700000000 * 1000, hi = lo + 5_000_000;
    const result = parseTerminalClobHistory({ history: [
      { t: 1700000002, p: "0.45" },
      { t: 1700000001, p: 0.4 },
      { t: 1700000002, p: "0.48" },
      { t: 1700000003, p: 1.2 },
      { t: 1700000004, p: null },
      { t: 1700000005, p: -0.1 },
      { t: 1699999000, p: "0.3" },
    ] }, lo, hi);
    // 0 from a missing/null price must NOT be treated as a valid observed quote.
    expect(result).toEqual([
      { t: 1700000001000, p: 0.4 },
      { t: 1700000002000, p: 0.48 },
    ]);
  });
  it("fails closed when response lacks history or returns unreasonable data", () => {
    expect(() => parseTerminalClobHistory({ unknown: [] }, 0, 100)).toThrow();
    expect(() => parseTerminalClobHistory({ history: Array(2001).fill({t:1,p:0.5}) }, 0, 10000)).toThrow();
  });
});
