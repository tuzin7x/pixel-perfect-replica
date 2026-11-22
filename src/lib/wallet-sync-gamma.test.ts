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
