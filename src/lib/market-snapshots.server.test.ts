import { describe, expect, it } from "vitest";
import { recordMarketSnapshots, snapshotDraft } from "./market-snapshots.server";
import type { QuoteResult } from "./polymarket/market-data";

const NOW = Date.UTC(2026, 10, 4, 17, 40);
const KO = new Date(NOW + 15 * 60_000).toISOString();
const quote = (o: Partial<QuoteResult> = {}): QuoteResult => ({
  matchId: "m1", fixtureStatus: "upcoming", eventId: "e", marketId: "mk", marketUrl: "https://polymarket.com/event/cs2-x",
  team1Label: "A", team2Label: "B", marketTitle: "A vs B", gameStartTime: KO, capturedAt: new Date(NOW).toISOString(),
  bookUpdatedAt: null, token1: "1", token2: "2", source: "Polymarket CLOB", feed: "rest", status: "open", liquidity: "tradeable",
  team1: { ask: 0.6, bid: 0.58, askSize: 100, decimalOdds: 1 / 0.6 }, team2: { ask: 0.43, bid: 0.4, askSize: 100, decimalOdds: 1 / 0.43 },
  spread1: 0.02, spread2: 0.03, tournament: null, format: "BO3", verifying: false, tradeable: true, simulationOnly: true, ...o,
} as QuoteResult);
const fixture = { id: "m1", team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: KO };

describe("snapshotDraft", () => {
  it("keeps both sides of an open book observed before kickoff", () => {
    expect(snapshotDraft(fixture, quote())).toMatchObject({ match_id: "m1", team1_ask: 0.6, team2_bid: 0.4, tradeable: true, source: "polymarket" });
  });
  it("rejects suspended, resolved, mismatched or post-kickoff quotes", () => {
    expect(snapshotDraft(fixture, quote({ status: "suspended" }))).toBeNull();
    expect(snapshotDraft(fixture, quote({ resolved: true }))).toBeNull();
    expect(snapshotDraft(fixture, quote({ matchId: "other" }))).toBeNull();
    expect(snapshotDraft(fixture, quote({ capturedAt: KO }))).toBeNull();
  });
});

function fakeDb(tables: Record<string, any[]>, errors: Record<string, any> = {}) {
  const writes: any[] = [];
  const db = { from: (table: string) => {
    let op = "select", value: any;
    const q: any = {
      select: () => q, eq: () => q, lt: () => q, lte: () => q, gt: () => q, not: () => q, in: () => q, order: () => q, limit: () => q,
      upsert: (v: any) => { op = "upsert"; value = v; return q; },
      then: (res: (v: unknown) => unknown) => {
        if (errors[table]) return Promise.resolve(res({ data: null, error: errors[table] }));
        if (op === "upsert") writes.push(...value);
        return Promise.resolve(res({ data: op === "upsert" ? value.map((_: any, i: number) => ({ id: String(i) })) : tables[table] ?? [], error: null }));
      },
    };
    return q;
  } };
  return { db, writes };
}
const match = { id: "m1", status: "upcoming", scheduled_at: KO, format: "BO3", team1_id: "a", team2_id: "b", team1: { name: "A" }, team2: { name: "B" } };

describe("recordMarketSnapshots", () => {
  it("records once per fixture and skips fixtures already captured", async () => {
    const run = fakeDb({ matches: [match], market_kickoff_snapshots: [] });
    const r = await recordMarketSnapshots(run.db, NOW, async () => ({ quotes: { m1: quote() } }));
    expect(r).toEqual({ recorded: 1, eligible: 1 });
    expect(run.writes[0]).toMatchObject({ match_id: "m1", team1_id: "a", team2_id: "b", scheduled_at: KO });
    const again = fakeDb({ matches: [match], market_kickoff_snapshots: [{ match_id: "m1" }] });
    let called = false;
    expect((await recordMarketSnapshots(again.db, NOW, async () => { called = true; return { quotes: {} }; })).recorded).toBe(0);
    expect(called).toBe(false);
  });
  it("a PandaScore-confirmed reschedule is captured; a postponed row \"em verificação\" is not", async () => {
    const fresh = { ...match, status: "postponed", fetched_at: new Date(NOW - 5 * 60_000).toISOString() };
    const run = fakeDb({ matches: [fresh], market_kickoff_snapshots: [] });
    expect(await recordMarketSnapshots(run.db, NOW, async () => ({ quotes: { m1: quote() } }))).toEqual({ recorded: 1, eligible: 1 });
    const stale = fakeDb({ matches: [{ ...fresh, fetched_at: new Date(NOW - 3 * 3600_000).toISOString() }], market_kickoff_snapshots: [] });
    expect(await recordMarketSnapshots(stale.db, NOW, async () => ({ quotes: { m1: quote() } }))).toEqual({ recorded: 0, eligible: 0 });
  });
  it("reports a missing table instead of failing the job", async () => {
    const run = fakeDb({ matches: [match] }, { market_kickoff_snapshots: { code: "PGRST205", message: "Could not find the table 'public.market_kickoff_snapshots'" } });
    expect(await recordMarketSnapshots(run.db, NOW, async () => ({ quotes: {} }))).toEqual({ recorded: 0, eligible: 1, unavailable: true });
  });
});
