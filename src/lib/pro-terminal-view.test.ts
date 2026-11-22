import { describe, expect, it } from "vitest";
import {
  terminalNumber,
  terminalMoney,
  terminalPercent,
  terminalMatchesSearch,
  terminalTradeValue,
  terminalTradeTotal,
  terminalKeys,
} from "./pro-terminal-view";
import { normalizeTerminalPreferences } from "./use-terminal-preferences";
describe("terminal measurements and bounded viewer preferences", () => {
  it("distinguishes measured zero, numeric database strings, absent and invalid data", () => {
    expect(terminalNumber("0")).toBe(0);
    expect(terminalNumber("12.50")).toBe(12.5);
    for (const v of [null, undefined, "", true, {}, NaN, Infinity, "invalid"])
      expect(terminalNumber(v)).toBeNull();
    expect(terminalMoney(0)).toContain("0,00");
    expect(terminalPercent(0)).toBe("0,0%");
    expect(terminalPercent(null)).toBe("—");
  });
  it("searches across fields, accents and casing with all requested words", () => {
    expect(terminalMatchesSearch("FURIA são", "Furia", "São Paulo")).toBe(true);
    expect(terminalMatchesSearch("Furia missing", "Furia")).toBe(false);
    expect(terminalMatchesSearch("   ")).toBe(true);
  });
  it("never invents a missing price or silently understates a partial total", () => {
    expect(terminalTradeValue({ size: 25, price: 0.5 })).toBe(12.5);
    expect(terminalTradeValue({ size: 25, price: 0 })).toBe(0);
    expect(terminalTradeValue({ size: 25 })).toBeNull();
    expect(terminalTradeTotal([{ value_usd: 10 }, { size: 1 }])).toBeNull();
    expect(terminalTradeTotal([{ value_usd: "10.5" }, { value_usd: 0 }])).toBe(10.5);
    expect(terminalTradeTotal([])).toBe(0);
  });
  it("keeps cache scopes and preferences bounded independently", () => {
    expect(terminalKeys.anomalies(10)).not.toEqual(terminalKeys.anomalies(50));
    expect(
      normalizeTerminalPreferences({
        intervalMs: 1,
        minScore: -1,
        autoRefresh: "true",
        minTradeUsd: -1000,
      }),
    ).toEqual({ autoRefresh: true, intervalMs: 60000, minScore: 0, minTradeUsd: 1000 });
    expect(
      normalizeTerminalPreferences({
        intervalMs: 120000,
        minScore: 80,
        autoRefresh: false,
        minTradeUsd: 750.25,
      }),
    ).toEqual({ autoRefresh: false, intervalMs: 120000, minScore: 80, minTradeUsd: 750.25 });
  });
});

it("reconciles the wallet volume buckets with the dashboard total", async () => {
  const { terminalWalletVolumes } = await import("./pro-terminal-view");
  const trades = [
    { wallet_id: "w1", value_usd: 10 },
    { wallet_id: "w1", size: 50, price: 0.3 },
    { wallet_id: "w2", value_usd: 5 },
  ];
  const volumes = terminalWalletVolumes(trades);
  expect(volumes.get("w1")).toBe(25);
  expect(volumes.get("w2")).toBe(5);
  expect([...volumes.values()].reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(
    terminalTradeTotal(trades),
  );
  expect(terminalWalletVolumes([...trades, { wallet_id: "w1", price: 0.5 }]).get("w1")).toBeNull();
});
