import { describe, expect, it } from "vitest";
import { uniqueConditionLinks, verifyTerminalMarketLinks, verifiedConditionMarketLabels } from "./terminal-market-links";

const cid = `0x${"a".repeat(64)}`;
const when = "2026-11-21T18:00:00Z";
const title = "Counter-Strike: FURIA vs G2 (BO3) - Rivals";
const market = {
  id: "53123",
  conditionId: cid,
  question: title,
  groupItemTitle: "Match Winner",
  sportsMarketType: "moneyline",
  acceptingOrders: true,
  gameStartTime: when,
  outcomes: ["G2", "FURIA"],
  clobTokenIds: ["1".repeat(42), "2".repeat(42)],
};
const event = { id: "42", slug: "cs2-furia-g2-2026-11-21", title, markets: [market] };
const fixture = {
  id: "match",
  team1Name: "FURIA",
  team2Name: "G2",
  scheduledAt: when,
  format: "BO3",
  status: "upcoming",
};
const now = Date.parse(when) - 3600_000;

describe("wallet market identity", () => {
  it("uses the bytes32 condition from the exact Gamma market, including reversed labels", () => {
    expect(verifyTerminalMarketLinks([event], [fixture], [], now).links).toEqual([
      {
        match_id: "match",
        condition_id: cid,
        marketId: "53123",
        eventId: "42",
        marketUrl: `https://polymarket.com/event/${event.slug}`,
        marketStartAt: "2026-11-21T18:00:00.000Z",
        outcomes: ["FURIA", "G2"],
        outcomeIndices: [1, 0],
        match: { id: "match", team1_name: "FURIA", team2_name: "G2" },
      },
    ]);
  });
  it("refuses missing conditions, map markets, mismatched times and competing claims", () => {
    for (const candidate of [
      { ...market, conditionId: "53123" },
      { ...market, groupItemTitle: "Map 1 Winner" },
      { ...market, gameStartTime: "2026-11-21T19:00:00Z" },
    ]) {
      expect(
        verifyTerminalMarketLinks([{ ...event, markets: [candidate] }], [fixture], [], now).links,
      ).toEqual([]);
    }
    expect(
      verifyTerminalMarketLinks([event], [fixture, { ...fixture, id: "other" }], [], now).links,
    ).toEqual([]);
    expect(
      verifyTerminalMarketLinks(
        [
          {
            ...event,
            markets: [market, { ...market, id: "other", groupItemTitle: "Map 1 Winner" }],
          },
        ],
        [fixture],
        [],
        now,
      ).links,
    ).toEqual([]);
    expect(
      verifyTerminalMarketLinks(
        [event],
        [fixture],
        [{ match_id: "old", condition_id: cid.toUpperCase() }],
        now,
      ).links,
    ).toEqual([]);
    expect(
      uniqueConditionLinks([
        { match_id: "match", condition_id: cid },
        { match_id: "old", condition_id: cid },
      ]).get(cid),
    ).toBeNull();
  });
});

describe("exact market labels in the Radar", () => {
  const stored = {
    condition_id: cid, match_id: "match",
    market_name: "Counter-Strike: FURIA vs G2 - Map 2 Winner",
    outcome_0_condition: "G2", outcome_1_condition: "FURIA",
  };
  it("shows only the actual persisted question and outcome order of a unique claim", () => {
    const owners = uniqueConditionLinks([stored]);
    expect(verifiedConditionMarketLabels([stored], owners).get(cid)).toEqual({
      name: stored.market_name, outcomes: ["G2", "FURIA"],
    });
  });
  it("hides a market name when the condition is disputed by another match", () => {
    const claims = [stored, { ...stored, match_id: "wrong" }];
    const owners = uniqueConditionLinks(claims);
    expect(verifiedConditionMarketLabels(claims, owners).size).toBe(0);
  });
  it("does not infer market names from unverified source labels", () => {
    expect(verifiedConditionMarketLabels([
      { condition_id: cid, match_id: "match" },
      { ...stored, market_name: "" },
    ], uniqueConditionLinks([stored])).size).toBe(0);
  });
  it("refuses conflicting names even when match ownership is identical", () => {
    const owners = uniqueConditionLinks([stored]);
    expect(verifiedConditionMarketLabels([
      stored, { ...stored, market_name: "Another result" },
    ], owners).size).toBe(0);
  });
});
