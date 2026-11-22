import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "./pro-terminal-readers";
import { readTerminalMarketEvidence } from "./terminal-market-evidence.server";

const fixture = vi.hoisted(() => ({
  links: [] as {
    match_id: string;
    marketId: string;
    marketUrl: string;
    condition_id: string;
    marketStartAt?: string;
  }[],
  trades: vi.fn(),
  archived: vi.fn(),
  visibleMatch: vi.fn(),
}));
vi.mock("./terminal-market-links.server", () => ({
  readVerifiedTerminalLinks: async () => ({ links: fixture.links }),
}));
vi.mock("./pro-terminal-readers", () => ({ readTerminalConditionTrades: fixture.trades }));
vi.mock("./terminal-market-archive.server", () => ({ readArchivedTerminalLink: fixture.archived }));

const condition = "0x" + "a".repeat(64);
const tick = {
  match_id: "match",
  market_id: "right",
  source: "polymarket",
  team1_id: "team-a",
  team2_id: "team-b",
  tradeable: true,
  team1_ask: 0.52,
  team1_bid: 0.48,
  team2_ask: 0.52,
  team2_bid: 0.48,
  team1_depth_1c: 200,
  team2_depth_1c: 300,
};
function adminDb(rows: (typeof tick & { observed_at: string; fetched_at?: string })[]) {
  return {
    from: vi.fn(() => {
      let result = [...rows];
      const query = {
        select: () => query,
        eq: (k: keyof typeof tick, value: unknown) => {
          result = result.filter((row) => row[k] === value);
          return query;
        },
        lte: (key: "observed_at" | "fetched_at", value: string) => {
          result = result.filter((row) => (row[key] ?? row.observed_at) <= value);
          return query;
        },
        order: (_k: "observed_at", opts: { ascending: boolean }) => {
          result.sort(
            (a, b) => a.observed_at.localeCompare(b.observed_at) * (opts.ascending ? 1 : -1),
          );
          return query;
        },
        limit: async (count: number) => ({ data: result.slice(0, count), error: null }),
      };
      return query;
    }),
  };
}
const memberDb = {
  from: () => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: fixture.visibleMatch(),
          error: null,
        }),
      }),
    }),
  }),
} as unknown as Db;
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

beforeEach(() => {
  fixture.links = [
    {
      match_id: "match",
      marketId: "right",
      marketUrl: "https://polymarket.com/event/cs2-example",
      condition_id: condition,
    },
  ];
  fixture.trades.mockReset().mockResolvedValue([]);
  fixture.archived.mockReset();
  fixture.visibleMatch.mockReset().mockReturnValue({ team1_id: "team-a", team2_id: "team-b" });
});

describe("Terminal verified market evidence reader", () => {
  it("does not read snapshots or quotes when the match is invisible to the user", async () => {
    fixture.visibleMatch.mockReturnValue(null);
    const admin = adminDb([]);
    expect(await readTerminalMarketEvidence(memberDb, admin as unknown as Db, "match")).toEqual({
      status: "unlinked",
    });
    expect(fixture.archived).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("exposes a historical link and excludes price ticks at or after kickoff", async () => {
    fixture.visibleMatch.mockReturnValue({
      status: "finished",
      team1_id: "team-a",
      team2_id: "team-b",
    });
    const quotesThrough = ago(50);
    fixture.archived.mockResolvedValue({
      ...fixture.links[0],
      quotesThrough,
      providerVolumeUsd: 1820,
    });
    const eligible = { ...tick, observed_at: ago(60) };
    const admin = adminDb([eligible, { ...tick, observed_at: ago(49) }]);
    const result = await readTerminalMarketEvidence(memberDb, admin as unknown as Db, "match");
    expect(result).toMatchObject({
      status: "verified",
      conditionId: condition,
      archive: { providerVolumeUsd: 1820 },
      history: [{ at: eligible.observed_at }],
    });
  });

  it("never reads private tick data or trades for an unverified fixture", async () => {
    const admin = adminDb([]);
    expect(await readTerminalMarketEvidence(memberDb, admin as unknown as Db, "other")).toEqual({
      status: "unlinked",
    });
    expect(admin.from).not.toHaveBeenCalled();
    expect(fixture.trades).not.toHaveBeenCalled();
  });

  it("keeps only the matching market and team orientation, and exposes no other tick fields", async () => {
    const recent = {
      ...tick,
      observed_at: ago(1),
      fetched_at: ago(0.8),
      team1_ask: 0.61,
      team1_bid: 0.59,
      team2_ask: 0.41,
      team2_bid: 0.39,
    };
    const admin = adminDb([
      { ...tick, observed_at: ago(60) },
      recent,
      { ...recent, market_id: "other" },
      { ...recent, team1_id: "team-b", team2_id: "team-a" },
      { ...recent, observed_at: ago(-1) },
      { ...recent, observed_at: ago(0.5), fetched_at: ago(-1) },
    ]);
    const result = await readTerminalMarketEvidence(memberDb, admin as unknown as Db, "match");
    expect(result.status).toBe("verified");
    if (result.status !== "verified") throw new Error("missing verified identity");
    expect(result.history).toHaveLength(2);
    expect(result.history[0]).toEqual({
      at: recent.observed_at,
      knownAt: recent.fetched_at,
      midpoint1: 0.6,
      midpoint2: 0.4,
      spread1: expect.closeTo(0.02),
      spread2: expect.closeTo(0.02),
      depth1: 200,
      depth2: 300,
      tradeable: true,
    });
    expect(result.assessment.components.odds).toBeCloseTo(100);
    expect(result.assessment.score).toBeNull();
    expect(fixture.trades.mock.calls[0]?.[1]).toBe(condition);
  });

  it("clips a live fixture's pregame prices using the earlier verified market start", async () => {
    fixture.visibleMatch.mockReturnValue({
      status: "live",
      scheduled_at: ago(6),
      team1_id: "team-a",
      team2_id: "team-b",
    });
    fixture.links[0]!.marketStartAt = ago(8);
    const eligible = { ...tick, observed_at: ago(9) };
    const admin = adminDb([eligible, { ...tick, observed_at: ago(7) }]);
    const result = await readTerminalMarketEvidence(memberDb, admin as unknown as Db, "match");
    expect(result).toMatchObject({ status: "verified", history: [{ at: eligible.observed_at }] });
    if (result.status === "verified") expect(result.history).toHaveLength(1);
  });
});
