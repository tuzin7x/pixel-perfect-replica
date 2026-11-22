import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readArchivedTerminalLink,
  readArchivedTerminalLinks,
  verifyArchivedMarket,
} from "./terminal-market-archive.server";
import { validateTerminalArchiveConditions } from "./pro-terminal-contracts";
import type { Db } from "./pro-terminal-readers";

const dependencies = vi.hoisted(() => ({
  loadMarket: vi.fn(),
  loadClosedMarkets: vi.fn(),
  loadClosedEvents: vi.fn(),
  conditionClaims: vi.fn(),
}));
vi.mock("./polymarket/market-data.server", () => ({
  loadPolymarketMarketById: dependencies.loadMarket,
  loadClosedMarketsByCondition: dependencies.loadClosedMarkets,
  loadClosedCs2EventsById: dependencies.loadClosedEvents,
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
  dependencies.loadClosedMarkets.mockReset().mockResolvedValue([market]);
  dependencies.loadClosedEvents.mockReset().mockResolvedValue([]);
  dependencies.conditionClaims.mockReset().mockResolvedValue([]);
});

describe("archive verification from an observed condition", () => {
  const fixtureSnapshot = { ...snapshot, match_id: fixture.id };
  function archiveDb(snapshots = [fixtureSnapshot], fixtures = [fixture]) {
    const query = (data: unknown) => {
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        in: vi.fn(() => builder),
        limit: vi.fn(async () => ({ data, error: null })),
      };
      return builder;
    };
    const snapshotRead = query(snapshots);
    const fixtureRead = query(fixtures);
    const from = vi.fn((table: string) => {
      if (table === "market_kickoff_snapshots") return snapshotRead;
      if (table === "matches") return fixtureRead;
      throw new Error(`Unexpected table ${table}`);
    });
    return { db: { from } as unknown as Db, from, snapshotRead, fixtureRead };
  }

  it("validates the batch and canonicalizes duplicate conditions", () => {
    expect(
      validateTerminalArchiveConditions({ conditionIds: [condition.toUpperCase(), condition] }),
    ).toEqual([condition]);
    for (const conditionIds of [[], ["123"], Array(13).fill(condition)])
      expect(() => validateTerminalArchiveConditions({ conditionIds })).toThrow(
        "condições válidas",
      );
  });

  it("finds the fixture with a recorded pregame snapshot and returns its display data", async () => {
    const { db, snapshotRead, fixtureRead } = archiveDb();
    await expect(readArchivedTerminalLinks(db, [condition])).resolves.toEqual({
      checkedConditions: [condition],
      links: [
        {
          condition_id: condition,
          match_id: fixture.id,
          match: {
            id: fixture.id,
            format: "BO3",
            status: "finished",
            scheduled_at: fixture.scheduled_at,
            team1_name: "Team Liquid",
            team2_name: "Team Spirit",
          },
          marketUrl: snapshot.market_url,
        },
      ],
    });
    expect(dependencies.loadClosedMarkets).toHaveBeenCalledOnce();
    expect(dependencies.loadMarket).not.toHaveBeenCalled();
    expect(snapshotRead.in).toHaveBeenCalledWith("market_id", ["123"]);
    expect(fixtureRead.in).toHaveBeenCalledWith("id", [fixture.id]);
  });

  it("refuses duplicate conditions even if only one row is a series market", async () => {
    dependencies.loadClosedMarkets.mockResolvedValue([
      market,
      { ...market, id: "124", sportsMarketType: "child_moneyline" },
    ]);
    const { db, from } = archiveDb();
    expect((await readArchivedTerminalLinks(db, [condition])).links).toEqual([]);
    expect(from).not.toHaveBeenCalled();
  });

  it("refuses contested snapshot owners, conflicting saved claims and missing sports evidence", async () => {
    const duplicates = archiveDb([fixtureSnapshot, { ...fixtureSnapshot, match_id: "other" }]);
    expect((await readArchivedTerminalLinks(duplicates.db, [condition])).links).toEqual([]);
    dependencies.conditionClaims.mockResolvedValue([
      { condition_id: condition, match_id: "other" },
    ]);
    expect((await readArchivedTerminalLinks(archiveDb().db, [condition])).links).toEqual([]);
    dependencies.conditionClaims.mockResolvedValue([]);
    expect(
      (await readArchivedTerminalLinks(archiveDb([fixtureSnapshot], []).db, [condition])).links,
    ).toEqual([]);
  });

  it("links only the map listed under the verified official series event", async () => {
    const mapCondition = `0x${"b".repeat(64)}`;
    const event = {
      id: "7",
      slug: market.slug,
      gameId: 81,
      seriesSlug: "counter-strike",
      closed: true,
    };
    const child = {
      ...market,
      id: "124",
      conditionId: mapCondition,
      gameId: 82,
      groupItemTitle: "Map 2 Winner",
      sportsMarketType: "child_moneyline",
      events: [event],
    };
    dependencies.loadClosedMarkets.mockResolvedValue([child]);
    dependencies.loadClosedEvents.mockResolvedValue([
      { ...event, markets: [child, { ...market, gameId: 81 }] },
    ]);
    const { db } = archiveDb();
    const { links } = await readArchivedTerminalLinks(db, [mapCondition]);
    expect(links).toMatchObject([{ match_id: fixture.id, condition_id: mapCondition }]);
    expect(dependencies.loadClosedEvents).toHaveBeenCalledWith([event.id]);
    dependencies.loadClosedEvents.mockResolvedValue([
      { ...event, gameId: 99, markets: [child, { ...market, gameId: 99 }] },
    ]);
    expect((await readArchivedTerminalLinks(db, [mapCondition])).links).toEqual([]);
  });
});

describe("archived terminal market identity", () => {
  it("checks both teams even with reversed outcomes and bounds quotes at the earliest kickoff", () => {
    expect(verifyArchivedMarket(fixture, snapshot, market)).toEqual({
      marketId: "123",
      condition_id: condition,
      outcomes: ["Liquid", "Spirit"],
      outcomeIndices: [1, 0],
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

  it("uses an archived pregame quote to verify a reschedule and keeps the original quote cutoff", () => {
    const delayed = { ...fixture, scheduled_at: "2026-10-01T10:50:00Z" };
    const renamed = {
      ...market,
      gameStartTime: "2026-10-01T10:45:00Z",
      outcomes: '["Spirit","Sponsor Liquid"]',
    };
    const quote = {
      id: 5,
      match_id: fixture.id,
      market_id: snapshot.market_id,
      team1_id: snapshot.team1_id,
      team2_id: snapshot.team2_id,
      scheduled_at: "2026-10-01T10:45:00Z",
      observed_at: "2026-10-01T10:30:00Z",
      fetched_at: "2026-10-01T10:30:01Z",
      source: "polymarket",
      source_url: snapshot.market_url,
    };
    const aliases = new Map([["sponsorliquid", "liquid"]]);
    expect(verifyArchivedMarket(delayed, snapshot, renamed, { aliases })).toBeNull();
    expect(
      verifyArchivedMarket(delayed, snapshot, renamed, { aliases, quotes: [quote] }),
    ).toMatchObject({ quotesThrough: "2026-10-01T09:59:59.999Z", scheduleProof: { tickId: 5 } });
    const late = { ...quote, fetched_at: "2026-10-01T10:46:00Z" };
    expect(
      verifyArchivedMarket(delayed, snapshot, renamed, { aliases, quotes: [late] }),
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
