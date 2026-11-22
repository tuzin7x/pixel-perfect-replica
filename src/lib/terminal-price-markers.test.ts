import { describe, expect, it } from "vitest";
import { terminalPriceMarkers, type TerminalMarkerTrade } from "./terminal-price-markers";

const condition = `0x${"a".repeat(64)}`;
const t = (minute: number) => new Date(Date.UTC(2026, 5, 2, 18, minute)).toISOString();
const asOf = Date.parse(t(24));
const ticks = [10, 20].map((minute) => ({ at: t(minute), midpoint1: 0.6, midpoint2: 0.4 }));
const row = (
  id: string,
  minute: number,
  usd: number | null,
  tweaks: Partial<TerminalMarkerTrade> = {},
) => ({
  id,
  timestamp: t(minute),
  received_at: t(minute + 1),
  created_at: t(minute + 1),
  condition_id: condition,
  value_usd: usd,
  side: "BUY",
  outcome: "Equipe",
  ...tweaks,
});

describe("marcadores de cotação do Terminal", () => {
  it("keeps the verified condition, chart window, and distinct valid operations", () => {
    const trades = [
      row("irrelevant", 13, 1000, { condition_id: `0x${"b".repeat(64)}` }),
      row("early", 9, 900),
      row("late", 21, 900),
      row("backfilled", 16, 900, { received_at: t(25), created_at: t(26) }),
      row("stored later", 17, 900, { created_at: t(25) }),
      row("unavailable", 15, null),
      row("unknown side", 15, 900, { side: "UNKNOWN" }),
      row("sale", 20, 90, { side: "SELL", condition_id: condition.toUpperCase() }),
      row("buy", 10, 70),
      row("buy", 10, 70),
    ];
    expect(terminalPriceMarkers(condition, asOf, ticks, trades)).toMatchObject([
      { id: "buy", usd: 70, side: "BUY" },
      { id: "sale", usd: 90, side: "SELL" },
    ]);
  });

  it("selects the five largest values then returns them chronologically", () => {
    const trades = [40, 80, 20, 50, 30, 90, 60].map((amount, index) =>
      row(String(amount), index + 11, amount),
    );
    expect(
      terminalPriceMarkers(condition, asOf, ticks, trades).map((marker) => marker.usd),
    ).toEqual([40, 80, 50, 90, 60]);
  });

  it("requires two distinct valid price observations and a canonical condition", () => {
    expect(terminalPriceMarkers(condition, asOf, [ticks[0]!], [row("a", 11, 20)])).toEqual([]);
    expect(terminalPriceMarkers("unexpected", asOf, ticks, [row("a", 11, 20)])).toEqual([]);
    expect(
      terminalPriceMarkers(
        condition,
        asOf,
        [{ ...ticks[0]!, midpoint1: null }, ticks[1]!],
        [row("a", 17, 20)],
      ),
    ).toEqual([]);
  });
});
