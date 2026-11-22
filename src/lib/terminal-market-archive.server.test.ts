import { beforeEach, describe, expect, it, vi } from "vitest";
import { readArchivedTerminalLink, verifyArchivedMarket } from "./terminal-market-archive.server";
import type { Db } from "./pro-terminal-readers";

const dependencies = vi.hoisted(() => ({
  loadMarket: vi.fn(),
  conditionClaims: vi.fn(),
}));
vi.mock("./polymarket/market-data.server", () => ({
  loadPolymarketMarketById: dependencies.loadMarket,
}));
vi.mock("./pro-terminal-readers", () => ({
  readConditionClaims: dependencies.conditionClaims,
}));

const condition = "0x" + "a".repeat(64);
const fixture = {
  id: "match-a",
  status: "finished",
  format: "BO3",
  team1_id: "team-a",
  team2_id: "team-b",
  team1: { name: "Team Liquid" },
  team2: { name: "Team Spirit" },
  scheduled_at: "2026-10-01T10:00:00.000Z",
};
const snapshot = {
  team1_id: fixture.team1_id,
  team2_id: fixture.team2_id,
  format: fixture.format,
  scheduled_at: fixture.scheduled_at,
  observed_at: "2026-10-01T09:35:00.000Z",
  market_id: "123",
  market_url: "https://polymarket.com/event/cs2-spi-liq-2026-10-01",
};
const market = {
  id: "123",
  conditionId: condition.toUpperCase(),
  question: "Counter-Strike: Spirit vs Liquid (BO3) - Tournament",
  outcomes: '["Spirit","Liquid"]',
  groupItemTitle: "Match Winner",
  sportsMarketType: "moneyline",
  gameStartTime: "2026-10-01 09:50:00+00",
  slug: "cs2-spi-liq-2026-10-01",
  closed: true,
  volumeNum: 1820,
};

function fakeAdmin(claims: string[] = [fixture.id]) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({ data: snapshot, error: null })),
    limit: vi.fn(async () => ({ data: claims.map((match_id) => ({ match_id })), error: null })),
  };
  return { from: vi.fn(() => query) } as unknown as Db;
}

beforeEach(() => {
  dependencies.loadMarket.mockReset().mockResolvedValue(market);
  dependencies.conditionClaims.mockReset().mockResolvedValue([]);
});

describe("archived terminal market identity", () => {
  it("checks both teams even with reversed outcomes and bounds quotes at the earliest kickoff", () => {
    expect(verifyArchivedMarket(fixture, snapshot, market)).toEqual({
      marketId: "123",
      condition_id: condition,
      outcomes: ["Liquid", "Spirit"],
      marketUrl: snapshot.market_url,
      providerVolumeUsd: 1820,
      quotesThrough: "2026-10-01T09:49:59.999Z",
    });
  });

  it.each([
    { id: "124" },
    { groupItemTitle: "Map 1 Winner" },
    { sportsMarketType: "child_moneyline" },
    { outcomes: '["Spirit","FURIA"]' },
    { slug: "cs2-different-event" },
    { conditionId: "123" },
    { closed: false },
    { gameStartTime: "2026-10-01T11:00:00Z" },
    { question: "Counter-Strike: Spirit vs Liquid (BO5) - Tournament" },
  ])("refuses conflicting provider metadata: %j", (conflict) => {
    expect(verifyArchivedMarket(fixture, snapshot, { ...market, ...conflict })).toBeNull();
  });

  it("rejects reversed sports identities and snapshots observed after the market kickoff", () => {
    expect(verifyArchivedMarket(fixture, { ...snapshot, team1_id: "team-b" }, market)).toBeNull();
    expect(
      verifyArchivedMarket(fixture, { ...snapshot, observed_at: "2026-10-01T09:54:00Z" }, market),
    ).toBeNull();
  });

  it("rejects contested snapshot IDs and conflicting condition owners", async () => {
    const db = {} as Db;
    expect(
      await readArchivedTerminalLink(db, fakeAdmin([fixture.id, "other"]), fixture),
    ).toBeNull();
    expect(dependencies.loadMarket).not.toHaveBeenCalled();
    dependencies.conditionClaims.mockResolvedValue([
      { condition_id: condition.toUpperCase(), match_id: "other" },
    ]);
    expect(await readArchivedTerminalLink(db, fakeAdmin(), fixture)).toBeNull();
    expect(dependencies.loadMarket).toHaveBeenCalledWith(snapshot.market_id);
  });
});
