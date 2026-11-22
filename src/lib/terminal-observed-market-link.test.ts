import { describe, expect, it } from "vitest";
import { verifyObservedMarketLinks, type ObservedMarketFixture } from "./terminal-observed-market-link";

const CONDITION = "0x" + "1".repeat(64);
const ALT = "0x" + "2".repeat(64);
const ID = "b3fc6703-8c94-423d-a89f-94cfa4f629b2";
const OTHER = "9ba5a8f2-bd65-4c2a-9c44-20f83cb221a4";
const fixture: ObservedMarketFixture = {
  id: ID, status: "finished", scheduledAt: "2026-11-22T12:04:00Z",
  format: "BO3", team1Name: "UNiTY esports", team2Name: "Monkeys",
};
const market = (conditionId=CONDITION, groupItemTitle="Match Winner", sportsMarketType="moneyline",
  outcomes: string[]=["UNiTY esports", "Monkeys"]) => ({
  id: "11223344", conditionId, groupItemTitle, sportsMarketType,
  gameStartTime: "2026-11-22T12:00:00Z",
  question: groupItemTitle === "Match Winner"
    ? "Counter-Strike: UNiTY esports vs Monkeys (BO3) - Playoffs"
    : groupItemTitle,
  outcomes: JSON.stringify(outcomes),
  events: [{ slug: "cs2-unity-esports-vs-monkeys-2026", title:
    "Counter-Strike: UNiTY esports vs Monkeys (BO3) - Playoffs" }],
});

describe("verified on-chain wallet market to CS2 fixture linking", () => {
  it("links a unique completed match from full Gamma event evidence and a 4-minute start offset", () => {
    expect(verifyObservedMarketLinks([market()], [fixture], [CONDITION])).toEqual({
      links: [{
        condition_id: CONDITION, match_id: ID,
        outcome_0_condition: "UNiTY esports", outcome_1_condition: "Monkeys",
        market_name: "Counter-Strike: UNiTY esports vs Monkeys (BO3) - Playoffs",
        marketId: "11223344", marketKind: "series",
        eventSlug: "cs2-unity-esports-vs-monkeys-2026",
        gameStartAt: "2026-11-22T12:00:00.000Z",
      }],
      unmatchedConditions: [], ambiguousConditions: [], unsupportedConditions: [],
    });
  });
  it("preserves exact market categories, never labeling a map as match winner", () => {
    for (const [group, type, outs, expected] of [
      ["Map 1 Winner", "child_moneyline", ["UNiTY esports","Monkeys"], "map"],
      ["Map Handicap: UNiTY (-1.5) vs Monkeys (+1.5)", "map_handicap", ["UNiTY esports","Monkeys"], "handicap"],
      ["O/U 2.5 Games", "totals", ["Over", "Under"], "total"],
    ] as const) {
      const row = market(CONDITION, group, type, [...outs]);
      const proof = verifyObservedMarketLinks([row], [fixture], [CONDITION]);
      expect(proof.links[0]?.marketKind).toBe(expected);
      expect(proof.links[0]?.outcome_0_condition).toBe(outs[0]);
    }
  });
  it("rejects markets that are a different type, sport or parent event", () => {
    for (const example of [
      { ...market(), groupItemTitle: "Map 1 Winner", sportsMarketType: "moneyline" },
      { ...market(), events: [{ slug: "soccer-unity", title: market().events[0]!.title }] },
      { ...market(), events: [{ slug: "cs2-unity", title: "Counter-Strike: Other vs Teams (BO3) - Playoffs" }] },
      { ...market(), events: [market().events[0], market().events[0]] },
      market(CONDITION, "O/U 2.5 Games", "totals", ["UNiTY esports","Monkeys"]),
    ]) {
      const report = verifyObservedMarketLinks([example], [fixture], [CONDITION]);
      expect(report.links).toHaveLength(0);
    }
  });
  it("refuses a mismatched BO format or a kickoff offset over 15 minutes", () => {
    expect(verifyObservedMarketLinks([market()], [
      { ...fixture, format: "BO1" },
    ], [CONDITION]).links).toHaveLength(0);
    expect(verifyObservedMarketLinks([market()], [
      { ...fixture, scheduledAt: "2026-11-22T12:16:00Z" },
    ], [CONDITION]).unmatchedConditions).toEqual([CONDITION]);
  });
  it("rejects duplicate local fixtures and duplicate Gamma conditions", () => {
    const amb1 = verifyObservedMarketLinks([market()], [
      fixture, { ...fixture, id: OTHER },
    ], [CONDITION]);
    expect(amb1.links).toHaveLength(0);
    expect(amb1.ambiguousConditions).toEqual([CONDITION]);
    const amb2 = verifyObservedMarketLinks([market(), market()], [fixture], [CONDITION]);
    expect(amb2.ambiguousConditions).toEqual([CONDITION]);
    expect(amb2.links).toEqual([]);
  });
  it("fails closed when Gamma repeats a requested condition with malformed contradictory data", () => {
    const accepted = market();
    const malformed = { ...market(), id: "778899", outcomes: "not-json" };
    const report = verifyObservedMarketLinks([accepted, malformed], [fixture], [CONDITION]);
    expect(report.links).toEqual([]);
    expect(report.ambiguousConditions).toEqual([CONDITION]);
    expect(report.unsupportedConditions).toEqual([]);
    expect(verifyObservedMarketLinks([malformed, accepted], [fixture], [CONDITION]).links).toEqual([]);
  });
  it("normalizes uppercase requested condition IDs without manufacturing unsupported results", () => {
    const report = verifyObservedMarketLinks([market()], [fixture], [CONDITION.toUpperCase().replace("0X", "0x")]);
    expect(report.links).toHaveLength(1);
    expect(report.unsupportedConditions).toEqual([]);
  });
  it("does not match a wallet market to another condition or take unsupported market IDs", () => {
    expect(verifyObservedMarketLinks([market(ALT)], [fixture], [CONDITION]).unsupportedConditions)
      .toEqual([CONDITION]);
    expect(verifyObservedMarketLinks([{ ...market(), id: "not-an-id" }], [fixture], [CONDITION]).links)
      .toEqual([]);
  });
  it("preserves outcomes even when Gamma sides are the reverse of the local fixture", () => {
    const inverse = market(CONDITION, "Match Winner", "moneyline", ["Monkeys", "UNiTY esports"]);
    const linked = verifyObservedMarketLinks([inverse], [fixture], [CONDITION]).links;
    expect(linked).toHaveLength(1);
    expect(linked[0]?.outcome_0_condition).toBe("Monkeys");
    expect(linked[0]?.outcome_1_condition).toBe("UNiTY esports");
  });
  it("rejects cancelled and postponed local matches", () => {
    for (const status of ["cancelled", "postponed"]) {
      expect(verifyObservedMarketLinks([market()], [
        { ...fixture, status },
      ], [CONDITION]).links).toHaveLength(0);
    }
  });
});
