import { describe, expect, it } from "vitest";
import { buildInitialSignal } from "./terminal-initial-signal";

const t = (minute: number) => new Date(Date.UTC(2026, 5, 2, 18, minute)).toISOString();
const fixture = {
  id: "fixture",
  status: "upcoming" as const,
  scheduled_at: t(30),
  format: "BO3" as const,
  team1_id: "one",
  team2_id: "two",
};
const link = {
  match_id: fixture.id,
  condition_id: `0x${"b".repeat(64)}`,
  eventId: "90",
  marketId: "42",
  marketUrl: "https://polymarket.com/event/cs2-test",
  marketStartAt: t(23),
  outcomes: ["Outcome um", "Outcome dois"] as const,
  match: { id: fixture.id, team1_name: "Equipe um", team2_name: "Equipe dois" },
};
const opening = {
  id: 1,
  match_id: fixture.id,
  market_id: link.marketId,
  source: "polymarket",
  source_id: "polymarket",
  scheduled_at: fixture.scheduled_at,
  team1_id: "one",
  team2_id: "two",
  observed_at: t(0),
  fetched_at: t(0),
  tradeable: true,
  team1_bid: 0.49,
  team1_ask: 0.51,
  team2_bid: 0.49,
  team2_ask: 0.51,
};
const quote = {
  ...opening,
  id: 2,
  observed_at: t(19),
  fetched_at: t(19),
  team1_bid: 0.56,
  team1_ask: 0.58,
  team2_bid: 0.42,
  team2_ask: 0.44,
};
const valid = { fixture, link, opening, quote, now: Date.parse(t(20)) };

describe("primeira observação pré-jogo", () => {
  it("freezes the threshold move, price, side, identity, and exact evidence", () => {
    expect(buildInitialSignal(valid)).toMatchObject({
      condition_id: link.condition_id,
      selected_team_id: fixture.team1_id,
      outcome: "Outcome um",
      book_price: 0.58,
      score: 70,
      rule_version: "initial-price-v1",
      observed_at: t(20),
      opening_tick_id: 1,
      quote_tick_id: 2,
      fetched_at: t(19),
      market_start_at: t(23),
    });
  });

  it("represents an opposite drift with the other side and saturates the score", () => {
    expect(
      buildInitialSignal({
        ...valid,
        quote: { ...quote, team1_bid: 0.37, team1_ask: 0.39, team2_bid: 0.61, team2_ask: 0.63 },
      }),
    ).toMatchObject({
      selected_team_id: "two",
      outcome: "Outcome dois",
      book_price: 0.63,
      score: 100,
    });
  });

  it("uses both sides and refuses a unilateral move or a value below the threshold", () => {
    expect(
      buildInitialSignal({ ...valid, quote: { ...quote, team2_bid: 0.49, team2_ask: 0.51 } }),
    ).toBeNull();
    expect(buildInitialSignal({ ...valid, quote: { ...quote, team2_ask: 0.441 } })).toBeNull();
  });

  it.each([
    { ...quote, observed_at: t(17) },
    { ...quote, fetched_at: t(21) },
    { ...quote, fetched_at: t(18) },
    { ...quote, tradeable: false },
    { ...quote, team1_bid: null },
    { ...quote, team1_id: "two", team2_id: "one" },
    { ...quote, scheduled_at: t(29) },
    { ...quote, market_id: "99" },
    { ...quote, observed_at: opening.observed_at },
  ])("refuses stale, future, wrong-scope or invalid evidence", (wrongQuote) => {
    expect(buildInitialSignal({ ...valid, quote: wrongQuote })).toBeNull();
  });

  it("stops at either kickoff and rejects unexpected provider URLs", () => {
    expect(buildInitialSignal({ ...valid, now: Date.parse(link.marketStartAt) })).toBeNull();
    expect(buildInitialSignal({ ...valid, fixture: { ...fixture, status: "live" } })).toBeNull();
    expect(
      buildInitialSignal({
        ...valid,
        link: { ...link, marketUrl: "https://example.org/event/cs2-test" },
      }),
    ).toBeNull();
  });
});
