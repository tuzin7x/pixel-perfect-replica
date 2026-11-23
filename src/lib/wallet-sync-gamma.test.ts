import { describe, expect, it } from "vitest";
import { parseGammaOutcomes, prioritizeWalletMarkets } from "./wallet-sync.server";
import type { PolymarketCatalogGame } from "./polymarket/market-catalog";

describe("Gamma outcomes (Wallet Tracker)", () => {
  it("lê o texto JSON que a Gamma devolve", () => {
    expect(parseGammaOutcomes('["against All authority", "INFURITY Gaming"]')).toEqual([
      "against All authority",
      "INFURITY Gaming",
    ]);
  });
  it("aceita lista e recusa formato inválido", () => {
    expect(parseGammaOutcomes(["A", "B"])).toEqual(["A", "B"]);
    expect(parseGammaOutcomes("não é json")).toBeNull();
    expect(parseGammaOutcomes(42)).toBeNull();
  });
});

it("discovers liquid series before secondary markets and reserves one slot per canonical condition", () => {
  const series = `0x${"a".repeat(64)}`;
  const secondary = `0x${"b".repeat(64)}`;
  const game = (marketId: string): PolymarketCatalogGame => ({
    marketId,
    team1: "A",
    team2: "B",
    gameStartTime: "2026-11-22T12:00:00Z",
    format: "BO3",
    tournament: "CS2",
    eventId: "1",
    eventTitle: "A vs B",
    marketUrl: "https://polymarket.com/event/cs2-a-b",
    startedBySchedule: false,
  });
  expect(
    prioritizeWalletMarkets([
      { game: game(secondary), series: false, volume: 20000 },
      { game: game(series), series: true, volume: 2000 },
      { game: game(series.toUpperCase()), series: true, volume: 1000 },
      { game: game(`0x${"c".repeat(64)}`), series: true, volume: 0 },
    ]).map((candidate) => candidate.marketId),
  ).toEqual([series, secondary]);
});

test("live and next-24h markets come before bigger but distant ones (7x NEXT)", () => {
  const now = Date.parse("2026-11-23T12:00:00Z");
  const mk = (id: string, start: string, volume: number, series: boolean) => ({
    game: { marketId: `0x${id.repeat(64)}`, team1: "A", team2: "B", gameStartTime: start, format: "BO3" as const, tournament: "CS2", eventId: id, eventTitle: "A vs B", marketUrl: "https://polymarket.com/event/x", startedBySchedule: false },
    volume, series,
  });
  const out = prioritizeWalletMarkets([
    mk("a", "2026-11-30T12:00:00Z", 900_000, true),
    mk("b", "2026-11-23T18:00:00Z", 500, false),
    mk("c", "2026-11-23T14:00:00Z", 800, true),
    mk("d", "2026-11-23T10:00:00Z", 100, true),
  ], now).map((g) => g.marketId[2]);
  expect(out).toEqual(["d", "c", "b", "a"]);
});

test("deduplication keeps the series-winner classification despite a higher-volume duplicate", () => {
  const condition = `0x${"e".repeat(64)}`;
  const other = `0x${"f".repeat(64)}`;
  const game = (marketId: string): PolymarketCatalogGame => ({
    marketId, team1: "A", team2: "B", gameStartTime: "2026-11-23T14:00:00Z",
    format: "BO3", tournament: "CS2", eventId: "1", eventTitle: "A vs B",
    marketUrl: "https://polymarket.com/event/x", startedBySchedule: false,
  });
  const candidates = [
    { game: game(condition), series: false, volume: 100_000 },
    { game: game(other), series: true, volume: 5_000 },
    { game: game(condition.toUpperCase()), series: true, volume: 100 },
  ];
  const expected = [condition, other];
  expect(prioritizeWalletMarkets(candidates, Date.parse("2026-11-23T12:00:00Z")).map((g) => g.marketId)).toEqual(expected);
  expect(prioritizeWalletMarkets([...candidates].reverse(), Date.parse("2026-11-23T12:00:00Z")).map((g) => g.marketId)).toEqual(expected);
});
