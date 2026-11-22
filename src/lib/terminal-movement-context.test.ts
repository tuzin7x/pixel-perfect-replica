import { describe, expect, it } from "vitest";
import { movementContext } from "./terminal-movement-context";

const condition = `0x${"a".repeat(64)}`;
const at = "2026-11-22T12:00:00Z";
const knownAt = "2026-11-22T12:00:01Z";
const market = {
  conditionId: condition,
  outcomes: ["Equipe A", "Equipe B"] as const,
  teamIds: ["one", "two"] as const,
  history: [{ at, knownAt, tradeable: true, midpoint1: 0.6, midpoint2: 0.4 }],
};
const match = {
  status: "live",
  source_id: "pandascore",
  scheduled_at: "2026-11-22T11:50:00Z",
  team1_id: "one",
  team2_id: "two",
  team1_score: 0,
  team2_score: 1,
  live_updated_at: knownAt,
};
const baseTrade = {
  id: "buy",
  wallet_id: "w",
  condition_id: condition,
  side: "BUY",
  timestamp: at,
};
const trades = [
  { ...baseTrade, outcome: "Equipe A", outcome_index: 1 },
  { ...baseTrade, id: "b", outcome: "Equipe B", outcome_index: 0 },
];

describe("verified context for Large Movements", () => {
  it("maps recorded ticks and a live scoreboard to the verified outcome even when trade slots are reversed", () => {
    expect(movementContext(market, trades, match)).toEqual([
      {
        kind: "price",
        conditionId: condition,
        source: "Polymarket",
        outcomeIndex: 1,
        at,
        knownAt,
        midpoint: 0.6,
      },
      {
        kind: "price",
        conditionId: condition,
        source: "Polymarket",
        outcomeIndex: 0,
        at,
        knownAt,
        midpoint: 0.4,
      },
      {
        kind: "sports",
        conditionId: condition,
        source: "PandaScore",
        outcomeIndex: 1,
        at: knownAt,
        knownAt,
        state: "trailing",
        changed: false,
      },
      {
        kind: "sports",
        conditionId: condition,
        source: "PandaScore",
        outcomeIndex: 0,
        at: knownAt,
        knownAt,
        state: "leading",
        changed: false,
      },
    ]);
  });

  it("withholds context with missing/conflicting outcome evidence or changed fixture identity", () => {
    expect(movementContext(market, trades.slice(0, 1), match)).toEqual([]);
    expect(
      movementContext(market, [...trades, { ...trades[0]!, outcome_index: 0 }], match),
    ).toEqual([]);
    expect(movementContext(market, trades, { ...match, team1_id: "other" })).toEqual([]);
  });

  it("uses the verified provider index on a one-sided ledger and refuses a contradictory row", () => {
    const indexed = { ...market, outcomeIndices: [1, 0] as const };
    expect(movementContext(indexed, trades.slice(0, 1), match)).toEqual(
      movementContext(market, trades, match),
    );
    expect(movementContext(indexed, [{ ...trades[0]!, outcome_index: 0 }], match)).toEqual([]);
  });

  it("withholds prices without an ingestion timestamp and never infers a live state from a finished fixture", () => {
    const unobserved = {
      ...market,
      history: [{ at, tradeable: true, midpoint1: 0.6, midpoint2: 0.4 }],
    };
    expect(movementContext(unobserved, trades, { ...match, status: "finished" })).toEqual([]);
  });
});
