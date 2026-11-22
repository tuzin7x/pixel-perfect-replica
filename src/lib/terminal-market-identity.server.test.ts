import { describe, expect, it } from "vitest";
import {
  parseTerminalGammaMarket, validateTerminalMarketIdentityRequest,
} from "./terminal-market-identity.server";

const condition = "0x" + "a".repeat(64);
const expected = new Set([condition]);
const row = {
  conditionId: condition.toUpperCase().replace(/^0X/, "0x"),
  question: "Winner of match",
  outcomes: '["WBT","Phantom"]',
  outcomePrices: '["0.23","0.77"]',
  events: [{ title: "WBT vs Phantom", slug: "wbt-vs-phantom" }],
  closed: false,
};

describe("Gamma identities for wallet fills", () => {
  it("matches a condition exactly and exposes separately sourced outcomes", () => {
    const x = parseTerminalGammaMarket(row, expected, "2026-11-22T13:00:00.000Z");
    expect(x).toMatchObject({
      conditionId: condition,
      eventTitle: "WBT vs Phantom",
      eventSlug: "wbt-vs-phantom",
      outcomes: ["WBT", "Phantom"],
      snapshotPrices: [0.23, 0.77],
      closed: false,
      source: "gamma",
    });
  });
  it("does not trust metadata for another condition or malformed slug", () => {
    expect(parseTerminalGammaMarket(row, new Set(["0x" + "b".repeat(64)]), "2026-11-22T13:00:00Z")).toBeNull();
    const malformed = parseTerminalGammaMarket({
      ...row,
      events: [{ title: "WBT vs Phantom", slug: "https://evil.test/x" }],
    }, expected, "2026-11-22T13:00:00Z");
    expect(malformed?.eventSlug).toBeNull();
  });
  it("rejects malformed outcome arrays and out-of-range snapshot prices", () => {
    const parsed = parseTerminalGammaMarket({
      ...row, outcomes: '["WBT","Phantom"]', outcomePrices: '["1.7", "-0.5"]',
    }, expected, "2026-11-22T13:00:00Z");
    expect(parsed?.snapshotPrices).toEqual([null, null]);
    const invalid = parseTerminalGammaMarket({ ...row, outcomes: "{oops" }, expected, "2026-11-22T13:00:00Z");
    expect(invalid?.outcomes).toEqual([]);
    expect(invalid?.snapshotPrices).toEqual([]);
  });
  it("accepts only bounded valid condition IDs and deduplicates", () => {
    expect(validateTerminalMarketIdentityRequest({ conditionIds: [condition, condition] }))
      .toEqual({ conditionIds: [condition] });
    expect(() => validateTerminalMarketIdentityRequest({ conditionIds: ["bad"] })).toThrow();
    expect(() => validateTerminalMarketIdentityRequest({ conditionIds: Array(21).fill(condition) })).toThrow();
  });
});
