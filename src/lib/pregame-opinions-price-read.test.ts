import {beforeEach, describe, expect, it, vi} from "vitest";

/**
 * Audit Z1 (2026-11-14): a failed Polymarket read (CLOB 503/429/timeout, invalid payload, Gamma down)
 * must never freeze a terminal "sem odd" abstention. Only a SUCCESSFUL read that found no market or
 * no usable book is a real absence. Exercises the real `recordPregameOpinions` with the market reader
 * and the insight builder mocked and an in-memory database.
 */
const now = Date.parse("2026-11-14T07:30:00Z");
const at = (min: number) => new Date(now + min * 60_000).toISOString();
const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

type Acq = "ok" | "market_absent" | "no_book" | "invalid_quote" | "read_failed" | "invalid_payload";
let market: { throws?: boolean; byFixture: Record<string, Acq> } = { byFixture: {} };
let readCalls = 0;

function quote(matchId: string, kickoff: string, failed = false) {
  const side = (ask: number) => ({ ask, bid: ask - 0.02, askSize: 100, decimalOdds: Math.round(100 / ask) / 100 });
  return {
    matchId, source: "Polymarket CLOB", fixtureStatus: "upcoming", verifying: false, status: "open",
    tradeable: !failed, simulationOnly: true, marketUrl: "https://polymarket.com/event/cs2-spirit-mouz-2026-11-14",
    marketId: "m-" + matchId, eventId: "e-" + matchId,
    token1: "1".repeat(40), token2: "2".repeat(40),
    team1: failed ? null : side(0.55), team2: failed ? null : side(0.47),
    spread1: 0.02, spread2: 0.02, capturedAt: new Date(now).toISOString(), bookUpdatedAt: new Date(now).toISOString(),
    gameStartTime: kickoff, liquidity: failed ? "no_book" : "ok", ...(failed ? { readFailed: true } : {}),
  };
}

vi.mock("./polymarket/market-data.server", () => ({
  ACQUISITION_FAILURES: new Set(["read_failed", "invalid_payload"]),
  getPolymarketQuotesForFixtures: async (rows: Array<{ id: string; scheduledAt: string }>) => {
    readCalls++;
    if (market.throws) throw new Error("Gamma 503");
    const quotes: Record<string, unknown> = {}, acquisition: Record<string, Acq> = {};
    for (const r of rows) {
      const a = market.byFixture[r.id] ?? "market_absent";
      acquisition[r.id] = a;
      if (a === "ok") quotes[r.id] = quote(r.id, r.scheduledAt);
      if (a === "read_failed" || a === "invalid_payload") quotes[r.id] = quote(r.id, r.scheduledAt, true);
    }
    return { quotes, acquisition, bookReads: { retries: 0, failedChunks: 0 } };
  },
}));

/* The models chose team1 with every input present (a decided pick, not a p10 wait). */
vi.mock("@/lib/opinions/pregame-insights.server", () => ({
  computePregameInsights: async (_db: unknown, opts: { matchIds: string[] }) => ({
    insights: Object.fromEntries(opts.matchIds.map(mid => [mid, {
      assessment: {
        kind: "recorded_model", probability1: 0.63, summary: "7x Intelligence AI: palpite.",
        evidenceGrade: { level: 2, reasons: [] },
        botViews: [{ mode: "ai", side: "team1", basis: "model", evidence: [] }],
      },
      mlForecast: { p1: 0.58, version: "lgbm-x", rev: "r4", recordedAt: at(-120) },
      ensembleP1: 0.61, agreementGate: { removed: false },
      form1: { played: 10, last90Days: { played: 6 } }, form2: { played: 10, last90Days: { played: 6 } }, coverage: { coveragePct: 80, factors: [] },
    }])),
  }),
}));

let fixtures: any[] = [];
let opinions: any[] = [];

const db = {
  from: (table: string) => {
    const filters: Array<(r: any) => boolean> = [];
    let limit = Infinity, upserted: any[] | null = null;
    const q: any = {
      select: () => q,
      in: (k: string, v: any[]) => { filters.push(r => v.includes(r[k])); return q; },
      not: (k: string, _op: string, v: any) => { if (v === null) filters.push(r => r[k] != null); return q; },
      gt: (k: string, v: string) => { filters.push(r => r[k] > v); return q; },
      lte: (k: string, v: string) => { filters.push(r => r[k] <= v); return q; },
      order: () => q,
      limit: (n: number) => { limit = n; return q; },
      or: (expr: string) => {
        const v = [...expr.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(x => JSON.parse(x[0]));
        filters.push(r => r.scheduled_at > v[0] || (r.scheduled_at === v[1] && r.id > v[2]));
        return q;
      },
      upsert: (rows: any[]) => {
        upserted = rows.filter(r => !opinions.some(o => o.match_id === r.match_id));
        opinions.push(...upserted);
        return q;
      },
      then: (resolve: (x: unknown) => unknown) => {
        if (upserted) return Promise.resolve(resolve({ data: upserted.map(r => ({ id: "op-" + r.match_id })), error: null }));
        const src = table === "matches" ? [...fixtures].sort((a, b) => (a.scheduled_at + a.id < b.scheduled_at + b.id ? -1 : 1)) : opinions;
        return Promise.resolve(resolve({ data: src.filter(r => filters.every(f => f(r))).slice(0, limit), error: null }));
      },
    };
    return q;
  },
};

const fixture = (n: number, kickoffMin: number) => ({
  id: id(n), status: "postponed", scheduled_at: at(kickoffMin), format: "BO3",
  team1_id: "team-a-" + n, team2_id: "team-b-" + n, team1: { name: "Spirit" }, team2: { name: "MOUZ" },
  tournament: { tier: "a" }, // p13: only tiers S/1/2/3 reach the price read
});

async function run() {
  const { recordPregameOpinions } = await import("./pregame-opinions.server");
  return recordPregameOpinions(db, now, { paused: false });
}

describe("recordPregameOpinions and a failed price read (audit Z1)", () => {
  beforeEach(() => { fixtures = []; opinions = []; market = { byFixture: {} }; readCalls = 0; });

  it("T-30 min, CLOB read failed: nothing is recorded, the fixture waits and the wait is counted", async () => {
    fixtures = [fixture(1, 30)];
    market.byFixture[id(1)] = "read_failed";
    const r = await run();
    expect(opinions).toHaveLength(0);
    expect(r).toMatchObject({ recorded: 0, checked: 1, waitedForPriceRead: 1 });
  });

  it("an invalid payload is treated like a failed read (wait, no abstention)", async () => {
    fixtures = [fixture(1, 30)];
    market.byFixture[id(1)] = "invalid_payload";
    expect(await run()).toMatchObject({ recorded: 0, waitedForPriceRead: 1 });
    expect(opinions).toHaveLength(0);
  });

  it("the next run with a valid quote records exactly one pick with the real odd", async () => {
    fixtures = [fixture(1, 30)];
    market.byFixture[id(1)] = "read_failed";
    await run();
    market.byFixture[id(1)] = "ok";
    const r = await run();
    expect(r.recorded).toBe(1);
    expect(opinions).toHaveLength(1);
    expect(opinions[0]).toMatchObject({ match_id: id(1), picked_team_id: "team-a-1" });
    expect(opinions[0].reference_odds).toBeGreaterThan(1);
    expect(opinions[0].inputs.marketGate).toBeUndefined();
    expect(await run()).toMatchObject({ recorded: 0 });
    expect(opinions).toHaveLength(1);
  });

  it("T-2 h with a failed read also waits", async () => {
    fixtures = [fixture(1, 120)];
    market.byFixture[id(1)] = "read_failed";
    expect(await run()).toMatchObject({ recorded: 0, waitedForPriceRead: 1 });
  });

  it("Gamma error (the whole read throws): waits, never an abstention", async () => {
    fixtures = [fixture(1, 30)];
    market.throws = true;
    expect(await run()).toMatchObject({ recorded: 0, waitedForPriceRead: 1 });
    expect(opinions).toHaveLength(0);
  });

  it("a SUCCESSFUL read without a market at T-30 min is a real absence: recorded abstention no_polymarket_odd", async () => {
    fixtures = [fixture(1, 30)];
    market.byFixture[id(1)] = "market_absent";
    const r = await run();
    expect(r).toMatchObject({ recorded: 1, waitedForPriceRead: 0 });
    expect(opinions[0]).toMatchObject({ picked_team_id: null, reference_odds: null });
    expect(opinions[0].inputs.marketGate).toMatchObject({ reason: "no_polymarket_odd", side: "team1" });
  });

  it("a successful read with a market but no usable book at T-2 h still waits for a price (p8 unchanged)", async () => {
    fixtures = [fixture(1, 120)];
    market.byFixture[id(1)] = "no_book";
    expect(await run()).toMatchObject({ recorded: 0, waitedForPriceRead: 0 });
  });

  it("a started fixture is not read or recorded at all", async () => {
    fixtures = [fixture(1, 0)];
    market.byFixture[id(1)] = "ok";
    expect(await run()).toEqual({ recorded: 0, checked: 0 });
    expect(readCalls).toBe(0);
  });

  it("mixed batch: the fixture read OK is recorded, the failed one waits", async () => {
    fixtures = [fixture(1, 30), fixture(2, 40), fixture(3, 50)];
    market.byFixture[id(1)] = "read_failed";
    market.byFixture[id(2)] = "ok";
    market.byFixture[id(3)] = "market_absent";
    const r = await run();
    expect(r).toMatchObject({ recorded: 2, checked: 3, waitedForPriceRead: 1 });
    const by = Object.fromEntries(opinions.map(o => [o.match_id, o]));
    expect(by[id(1)]).toBeUndefined();
    expect(by[id(2)]).toMatchObject({ picked_team_id: "team-a-2" });
    expect(by[id(3)]).toMatchObject({ picked_team_id: null });
  });
});
