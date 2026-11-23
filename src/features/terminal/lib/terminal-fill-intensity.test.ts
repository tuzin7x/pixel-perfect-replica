import { expect, it } from "vitest";
import { observedFillIntensities } from "./terminal-fill-intensity";
import { analyzeLargeMovements } from "@/features/terminal/lib/terminal-large-movements";

const first = {
  id: "target",
  condition: "condition",
  side: "BUY" as const,
  outcome: 0,
  at: 100,
  knownAt: 101,
  usd: 1_000,
};
const before = (n: number, extra = {}) =>
  Array.from({ length: n }, (_, index) => ({
    ...first,
    id: `prior-${index}`,
    at: index,
    knownAt: index,
    usd: index % 2 ? 500 : 1_000,
    ...extra,
  }));

it("reports a bounded descriptive percentile with ties and rejects future-known or unrelated context", () => {
  const refs = before(45);
  const other = before(40, { condition: "elsewhere" });
  const later = before(40, { knownAt: 110, usd: 100_000 });
  const opposite = before(40, { side: "SELL" as const });
  const anotherOutcome = before(40, { outcome: 1, usd: 100_000 });
  const result = observedFillIntensities(
    [first, ...refs, ...other, ...later, ...opposite, ...anotherOutcome],
    new Set([first.id]),
  );
  expect(result.get(first.id)).toEqual({ percentile: 75, sampleSize: 40 });
});

it("withholds a percentile below 20 observations known before execution", () => {
  expect(
    observedFillIntensities(
      [first, ...before(19), { ...first, id: "same", at: 99, knownAt: 100 }],
      new Set([first.id]),
    ).size,
  ).toBe(0);
});

it("publishes intensity only for a large fill and includes valid small fills in the reference", () => {
  const condition = `0x${"a".repeat(64)}`;
  const iso = (value: number) => new Date(value).toISOString();
  const rows = [...before(20), first].map((fill) => ({
    id: fill.id,
    wallet_id: fill.id === "target" ? "large" : `wallet-${fill.id}`,
    condition_id: condition,
    side: fill.side,
    outcome_index: fill.outcome,
    timestamp: iso(fill.at),
    received_at: iso(fill.knownAt),
    created_at: iso(fill.knownAt),
    value_usd: fill.id === "target" ? 1000 : 10,
    size: fill.id === "target" ? 2000 : 20,
    price: 0.5,
  }));
  const report = analyzeLargeMovements(rows, 1000, 200);
  expect([...report.wallets.keys()]).toEqual(["large"]);
  expect(report.movements.find((event) => event.kind === "large-buy")?.intensity).toEqual({
    percentile: 100,
    sampleSize: 20,
  });
});

it("requires a prior wallet and peer sample plus timestamped context for a historical deviation", () => {
  const condition = `0x${"a".repeat(64)}`;
  const otherCondition = `0x${"b".repeat(64)}`;
  const at = 1_000_000;
  const iso = (value: number) => new Date(value).toISOString();
  const tradeRow = (
    id: string,
    wallet: string,
    market: string,
    time: number,
    valueUsd: number,
  ) => ({
    id,
    wallet_id: wallet,
    condition_id: market,
    side: "BUY",
    outcome_index: 0,
    timestamp: iso(time),
    received_at: iso(time + 10),
    created_at: iso(time + 20),
    size: valueUsd * 2,
    price: 0.5,
  });
  const rows = Array.from({ length: 20 }, (_, index) => [
    tradeRow(`self-${index}`, "large", otherCondition, 300_000 + index * 1000, 10),
    tradeRow(`peer-${index}`, "other", condition, 300_000 + index * 1000, 10),
  ]).flat();
  rows.push(tradeRow("large-entry", "large", condition, at, 1200));
  const quotes = [
    { at: iso(at - 1000), knownAt: iso(at - 500), midpoint: 0.45 },
    { at: iso(at + 1000), knownAt: iso(at + 2000), midpoint: 0.57 },
  ].map((quote) => ({
    ...quote,
    conditionId: condition,
    kind: "price" as const,
    outcomeIndex: 0,
    source: "Polymarket",
  }));
  const result = (cut: number) =>
    analyzeLargeMovements(rows, 1000, cut, quotes).movements.find((m) => m.kind === "large-buy");
  expect(result(at + 1500)?.historicalDeviation).toBeUndefined();
  expect(result(at + 3000)).toMatchObject({
    walletIntensity: { percentile: 100, sampleSize: 20 },
    historicalDeviation: {
      version: "contextual-fill-v1",
      context: "price",
      availableAt: iso(at + 2000),
      peers: { percentile: 100, sampleSize: 20 },
    },
  });
});
