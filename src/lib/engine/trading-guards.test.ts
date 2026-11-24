import { describe, expect, it } from "vitest";
import { guardOrder, statusFromResponse, type GuardInput } from "./trading-guards";

const base: GuardInput = {
  realTrading: true,
  copytradeReal: true,
  secretsOk: true,
  geo: { blocked: false, country: "CO" },
  settings: {
    maxOrderCents: 1000,
    maxDayCents: 5000,
    maxPrice: 0.9,
    maxSignalAgeS: 600,
    copyMinSourceUsd: 1000,
    maxPriceDrift: 0.03,
  },
  spentTodayCents: 0,
  amountCents: 1000,
  side: "BUY",
  limitPrice: 0.55,
  bestPrice: 0.54,
  source: "manual",
};

describe("guardOrder", () => {
  it("passes a manual order within every limit", () =>
    expect(guardOrder(base)).toEqual({ ok: true, reasons: [] }));
  it("blocks when real trading is off, secrets are missing or the country is blocked/unknown", () => {
    expect(guardOrder({ ...base, realTrading: false }).ok).toBe(false);
    expect(guardOrder({ ...base, secretsOk: false }).reasons.join()).toMatch(
      /POLYMARKET_PRIVATE_KEY/,
    );
    expect(guardOrder({ ...base, geo: { blocked: true, country: "US" } }).reasons.join()).toMatch(
      /US/,
    );
    expect(guardOrder({ ...base, geo: { blocked: null, country: null } }).ok).toBe(false);
  });
  it("enforces the per-order and per-day limits on copies only; a manual bet has no size limit", () => {
    const c: GuardInput = { ...base, source: "copytrade", signalAgeS: 60, sourcePrice: 0.54, sourceUsd: 1500 };
    expect(guardOrder({ ...c, amountCents: 1001 }).ok).toBe(false);
    expect(guardOrder({ ...c, spentTodayCents: 4500, amountCents: 600 }).ok).toBe(false);
    expect(guardOrder({ ...c, spentTodayCents: 4000, amountCents: 1000 }).ok).toBe(true);
    expect(guardOrder({ ...base, amountCents: 500_000, spentTodayCents: 900_000 }).ok).toBe(true);
  });
  it("refuses a buy when the best ask is above the limit or the limit above the max price", () => {
    expect(guardOrder({ ...base, bestPrice: 0.56 }).ok).toBe(false);
    expect(guardOrder({ ...base, source: "copytrade", signalAgeS: 60, sourcePrice: 0.94, sourceUsd: 1500, limitPrice: 0.95, bestPrice: 0.94 }).ok).toBe(false);
    expect(guardOrder({ ...base, limitPrice: 0.95, bestPrice: 0.94 }).ok).toBe(true);
    expect(guardOrder({ ...base, bestPrice: null }).ok).toBe(false);
  });
  it("copytrade needs the switch, a fresh signal, a big enough source and little price drift", () => {
    const c: GuardInput = {
      ...base,
      source: "copytrade",
      signalAgeS: 60,
      sourcePrice: 0.52,
      sourceUsd: 1500,
    };
    expect(guardOrder(c).ok).toBe(true);
    expect(guardOrder({ ...c, copytradeReal: false }).ok).toBe(false);
    expect(guardOrder({ ...c, signalAgeS: 900 }).ok).toBe(false);
    expect(guardOrder({ ...c, sourceUsd: 500 }).ok).toBe(false);
    expect(guardOrder({ ...c, sourcePrice: 0.5 }).ok).toBe(false); // 54¢ vs 50¢ = 4¢ drift > 3¢
  });
});

describe("statusFromResponse", () => {
  it("maps CLOB responses", () => {
    expect(statusFromResponse({ success: true, status: "matched" })).toBe("filled");
    expect(statusFromResponse({ success: true, status: "unmatched" })).toBe("cancelled");
    expect(statusFromResponse({ success: true, status: "live" })).toBe("submitted");
    expect(statusFromResponse({ success: false, errorMsg: "not enough balance" })).toBe("rejected");
    expect(statusFromResponse(null)).toBe("rejected");
  });
});
