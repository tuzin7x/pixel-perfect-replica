import { describe, expect, it, vi } from "vitest";
import {
  readUnresolvedWalletAnomalies,
  readRecentWalletTrades,
  readLatestWalletSyncRuns,
  readTrackedWallets,
  readWatchedWallets,
  readWalletDetail,
  readMatchDetail,
  readWalletTrades,
  readMatchTrades,
  readMatchAnomalies,
  readMatches,
  readAnomalyRanking,
  readMarketFlow,
  readConditionClaims,
  readIndividualTerminalAnomalies,
  projectTerminalMatchEvidence,
  type Db,
} from "./pro-terminal-readers";

type Row = Record<string, any>;
/** Models filters, ordering, server caps and keyset IDs; never performs network/DB I/O. */
function database(
  tables: Record<string, Row[]>,
  errors: Record<string, unknown> = {},
  cap = Infinity,
) {
  const selects: Array<{ table: string; select: string }> = [];
  const aborts: AbortSignal[] = [];
  const from = vi.fn((table: string) => {
    let rows = [...(tables[table] ?? [])],
      limit = Infinity,
      one = false;
    const orders: Array<[string, boolean]> = [];
    const q: any = {
      select: (s: string) => {
        selects.push({ table, select: s });
        return q;
      },
      eq: (k: string, v: unknown) => {
        rows = rows.filter((r) => r[k] === v);
        return q;
      },
      is: (k: string, v: unknown) => {
        if (!k.includes(".")) rows = rows.filter((r) => (r[k] ?? null) === v);
        return q;
      },
      in: (k: string, v: unknown[]) => {
        rows = rows.filter((r) => v.includes(r[k]));
        return q;
      },
      ilike: (k: string, v: string) => {
        rows = rows.filter((r) => String(r[k]).toLowerCase() === v.toLowerCase());
        return q;
      },
      or: (filter: string) => {
        const claims = filter.split(",").map((value) => value.replace("condition_id.ilike.", ""));
        rows = rows.filter((r) => claims.includes(String(r.condition_id).toLowerCase()));
        return q;
      },
      gt: (k: string, v: string) => {
        rows = rows.filter((r) => r[k] > v);
        return q;
      },
      gte: (k: string, v: string) => {
        rows = rows.filter((r) => r[k] >= v);
        return q;
      },
      lte: (k: string, v: string) => {
        rows = rows.filter((r) => r[k] <= v);
        return q;
      },
      order: (
        k: string,
        opts?: { ascending?: boolean; referencedTable?: string; foreignTable?: string },
      ) => {
        if (!opts?.referencedTable && !opts?.foreignTable)
          orders.push([k, opts?.ascending !== false]);
        return q;
      },
      limit: (n: number, opts?: unknown) => {
        if (!opts) limit = n;
        return q;
      },
      maybeSingle: () => {
        one = true;
        return q;
      },
      abortSignal: (s: AbortSignal) => {
        aborts.push(s);
        return q;
      },
      then: (resolve: (x: unknown) => unknown) => {
        const selected = selects.filter((x) => x.table === table).at(-1)?.select ?? "";
        const malformed =
          [...selected].reduce((n, c) => n + (c === "(" ? 1 : c === ")" ? -1 : 0), 0) !== 0;
        const invalidJoin = table === "wallet_trades" && /match\s*:\s*matches\s*\(/.test(selected);
        const error =
          errors[table] ??
          (malformed
            ? { code: "PGRST100", message: "unbalanced select" }
            : invalidJoin
              ? { code: "PGRST200", message: "wallet_trades has no match FK" }
              : null);
        for (const [key, ascending] of [...orders].reverse())
          rows.sort((a, b) =>
            a[key] === b[key] ? 0 : (a[key] < b[key] ? -1 : 1) * (ascending ? 1 : -1),
          );
        const result = rows.slice(0, Math.min(limit, cap));
        return Promise.resolve(
          resolve({ data: error ? null : one ? (result[0] ?? null) : result, error }),
        );
      },
    };
    return q;
  });
  return { db: { from } as unknown as Db, from, selects, aborts };
}
const date = new Date().toISOString();
const globalOld = {
  id: "old",
  wallet_id: "w",
  total_trades: 2,
  realized_pnl: null,
  win_rate: null,
  calculated_for_market: null,
  last_calculated_at: "2026-11-20T10:00:00Z",
};
const globalNew = {
  ...globalOld,
  id: "new",
  total_trades: 8,
  last_calculated_at: "2026-11-21T10:00:00Z",
};
const scoped = {
  ...globalNew,
  id: "market",
  total_trades: 100,
  calculated_for_market: "condition",
  last_calculated_at: "2026-11-21T12:00:00Z",
};
const match = {
  id: "m",
  team1_id: "a",
  team2_id: "b",
  scheduled_at: date,
  team1: { id: "a", name: "FURIA" },
  team2: { id: "b", name: "Falcons" },
  tournaments: { name: "Rivals", tier: "s" },
};

describe("Pro Terminal readers: real response and schema contracts", () => {
  it("unwraps anomalies and keeps errors observable", async () => {
    const { db } = database({
      trade_anomalies: [{ id: "anomaly", wallet_id: "w", score: 80, resolved: false }],
    });
    expect((await readUnresolvedWalletAnomalies(db)).map((r) => r.wallet_id)).toEqual(["w"]);
    const error = { message: "permission denied", code: "42501" };
    await expect(
      readUnresolvedWalletAnomalies(database({}, { trade_anomalies: error }).db),
    ).rejects.toEqual(error);
    expect(await readUnresolvedWalletAnomalies(database({}).db)).toEqual([]);
  });

  it.each([
    ["recent trades", readRecentWalletTrades, "wallet_trades"],
    ["latest sync", readLatestWalletSyncRuns, "wallet_sync_runs"],
  ] as const)("%s unwraps rows and throws read failures", async (_name, reader, table) => {
    const rows = [{ id: "stored", timestamp: date, created_at: date }];
    expect(await reader(database({ [table]: rows }).db)).toEqual(rows);
    expect(await reader(database({}).db)).toEqual([]);
    const error = { message: "permission denied" };
    await expect(reader(database({}, { [table]: error }).db)).rejects.toEqual(error);
  });

  it("keeps every row despite a server row cap when aggregating recent trades", async () => {
    const rows = ["a", "b", "c"].map((id) => ({ id, timestamp: date }));
    expect(await readRecentWalletTrades(database({ wallet_trades: rows }, {}, 1).db)).toEqual(rows);
  });

  it("normalizes global analytics to the most recent object without inventing absent metrics", async () => {
    const { db } = database({
      wallet_addresses: [{ id: "w", is_watched: true, analytics: [globalOld, scoped, globalNew] }],
    });
    const [row] = await readTrackedWallets(db);
    expect(row!.analytics).toMatchObject({
      id: "new",
      total_trades: 8,
      realized_pnl: null,
      win_rate: null,
    });
    expect(
      (
        await readTrackedWallets(database({ wallet_addresses: [{ id: "x", analytics: [] }] }).db)
      )[0]!.analytics,
    ).toBeUndefined();
  });

  it("watchlist filters watched flags, including manual wallets", async () => {
    const { db } = database({
      wallet_addresses: [
        { id: "manual", source: "manual", is_watched: true },
        { id: "auto", source: "discovered", is_watched: false },
      ],
    });
    expect((await readWatchedWallets(db)).map((w) => w.id)).toEqual(["manual"]);
  });

  it("match trade/anomaly selects have balanced relationships and normalize wallet analytics", async () => {
    const wallet = { id: "w", analytics: [globalNew] };
    const { db } = database({
      wallet_trades: [{ id: "t", condition_id: "c", wallet }],
      trade_anomalies: [{ id: "a", match_id: "m", resolved: false, wallet }],
    });
    expect((await readMatchTrades(db, "c"))[0]!.wallet.analytics).toMatchObject({ id: "new" });
    expect((await readMatchAnomalies(db, "m"))[0] as any).toMatchObject({
      wallet: { analytics: { id: "new" } },
    });
  });

  it("wallet trades join matches by condition links, never an absent direct FK", async () => {
    const { db, selects } = database({
      wallet_trades: [{ id: "t", wallet_id: "w", condition_id: "c" }],
      match_market_links: [{ id: "k", condition_id: "c", match_id: match.id }],
      matches: [match],
    });
    const [row] = await readWalletTrades(db, "w");
    expect(row?.match).toMatchObject({ id: "m", team1_name: "FURIA", team2_name: "Falcons" });
    expect(
      selects
        .filter((q) => q.table === "wallet_trades")
        .every((q) => !q.select.includes("match:matches(")),
    ).toBe(true);
  });

  it("does not assign an ambiguous condition to an arbitrary match", async () => {
    const { db } = database({
      wallet_trades: [{ id: "t", wallet_id: "w", condition_id: "c" }],
      match_market_links: [
        { id: "k1", condition_id: "c", match_id: match.id },
        { id: "k2", condition_id: "c", match_id: "other" },
      ],
      matches: [match, { ...match, id: "other" }],
    });
    expect((await readWalletTrades(db, "w"))[0]?.match).toBeNull();
  });

  it.each([false, true])(
    "uses canonical wallet links even across case variants (conflict: %s)",
    async (conflict) => {
      const canonical = `0x${"a".repeat(64)}`;
      const variant = `0x${"A".repeat(64)}`;
      const other = { ...match, id: "other" };
      const { db } = database({
        wallet_trades: [{ id: "t", wallet_id: "w", condition_id: canonical }],
        match_market_links: [
          { id: "k1", condition_id: variant, match_id: match.id, match },
          ...(conflict
            ? [{ id: "k2", condition_id: canonical, match_id: other.id, match: other }]
            : []),
        ],
        matches: [match, other],
      });
      const [row] = await readWalletTrades(db, "w");
      if (conflict) expect(row?.match).toBeNull();
      else expect(row?.match).toMatchObject({ id: match.id, team1_name: "FURIA" });
    },
  );

  it("shows actual team names in fixture lists and anomaly rankings without requiring market links", async () => {
    const { db } = database({
      matches: [match],
      match_anomaly_scores: [{ match_id: "m", score: 80 }],
    });
    expect((await readMatches(db))[0]).toMatchObject({
      team1_name: "FURIA",
      team2_name: "Falcons",
    });
    expect((await readAnomalyRanking(db))[0]!.match).toMatchObject({
      team1_name: "FURIA",
      team2_name: "Falcons",
      tournament_name: "Rivals",
    });
  });

  it("propagates wallet, fixture, flow and trade failures instead of empty data", async () => {
    const error = { message: "database unavailable" };
    await expect(
      readWalletDetail(database({}, { wallet_addresses: error }).db, "0xabc"),
    ).rejects.toEqual(error);
    await expect(
      readWalletDetail(
        database({ wallet_addresses: [{ id: "w", address: "0xabc" }] }, { wallet_analytics: error })
          .db,
        "0xabc",
      ),
    ).rejects.toEqual(error);
    await expect(readMatchDetail(database({}, { matches: error }).db, "m")).rejects.toEqual(error);
    await expect(readMarketFlow(database({}, { wallet_trades: error }).db, "c")).rejects.toEqual(
      error,
    );
    await expect(readWalletTrades(database({}, { wallet_trades: error }).db, "w")).rejects.toEqual(
      error,
    );
  });

  it("market flow sums all pages and returns linked team names", async () => {
    const condition = `0x${"a".repeat(64)}`;
    const variant = `0x${"A".repeat(64)}`;
    const { db } = database(
      {
        wallet_trades: [
          {
            id: "a",
            condition_id: variant,
            timestamp: date,
            side: "BUY",
            size: "10",
            price: "0.4",
          },
          {
            id: "b",
            condition_id: condition,
            timestamp: date,
            side: "SELL",
            size: "5",
            price: "0.6",
          },
        ],
        match_market_links: [{ id: "k", condition_id: variant, match_id: match.id }],
        matches: [match],
      },
      {},
      1,
    );
    expect(await readMarketFlow(db, condition)).toMatchObject({
      buyVolume: 4,
      sellVolume: 3,
      netFlow: 1,
      match: { team1: { name: "FURIA" }, team2: { name: "Falcons" } },
    });
  });

  it("forwards the caller's abort signal into queries", async () => {
    const { db, aborts } = database({ wallet_addresses: [] });
    const signal = new AbortController().signal;
    await readTrackedWallets(db, signal);
    expect(aborts).toContain(signal);
  });
  it("refuses oversized aggregates instead of publishing a partial total", async () => {
    const rows = Array.from({ length: 10_001 }, (_, i) => ({
      id: String(i).padStart(6, "0"),
      timestamp: date,
    }));
    await expect(readRecentWalletTrades(database({ wallet_trades: rows }).db)).rejects.toThrow(
      /limite de leitura/,
    );
  });

  it("preserves a recorded zero notional and does not substitute a missing price with 1", async () => {
    expect(
      await readMarketFlow(
        database({
          wallet_trades: [
            {
              id: "t",
              condition_id: "c",
              timestamp: date,
              side: "BUY",
              value_usd: 0,
              size: "4",
              price: 0,
            },
          ],
        }).db,
        "c",
      ),
    ).toMatchObject({ buyVolume: 0, netFlow: 0 });
    await expect(
      readMarketFlow(
        database({
          wallet_trades: [
            { id: "t", condition_id: "c", timestamp: date, side: "BUY", size: "4", price: null },
          ],
        }).db,
        "c",
      ),
    ).rejects.toThrow(/volume inválido/);
  });

  it("includes partially closed positions and puts nearest upcoming fixtures first", async () => {
    const { db } = database({
      wallet_addresses: [{ id: "w", address: "0xabc" }],
      wallet_positions: [
        { id: "partial", wallet_id: "w", position_status: "partial" },
        { id: "closed", wallet_id: "w", position_status: "closed" },
      ],
      matches: [
        { ...match, id: "later", status: "upcoming", scheduled_at: "2026-11-24T10:00:00Z" },
        { ...match, id: "sooner", status: "upcoming", scheduled_at: "2026-11-22T10:00:00Z" },
      ],
    });
    expect((await readWalletDetail(db, "0xabc")).openPositions.map((p: any) => p.id)).toEqual([
      "partial",
    ]);
    expect((await readMatches(db, "upcoming")).map((m) => m.id)).toEqual(["sooner", "later"]);
  });

  it("never presents wallet creation defaults as a measured trade activity", async () => {
    const { db } = database({
      wallet_addresses: [
        { id: "new-manual", source: "manual", last_activity_at: date, latestTrades: [] },
        {
          id: "traded",
          last_activity_at: date,
          latestTrades: [{ timestamp: "2026-11-20T08:00:00Z" }],
        },
      ],
    });
    const rows = await readTrackedWallets(db);
    expect(rows.find((w) => w.id === "new-manual")?.last_activity_at).toBeNull();
    expect(rows.find((w) => w.id === "traded")?.last_activity_at).toBe("2026-11-20T08:00:00Z");
  });
  it("does not hide qualifying wallets behind the first 100 catalog entries", async () => {
    const rows = Array.from({ length: 135 }, (_, index) => ({ id: String(index).padStart(4, "0"), latestTrades: [] }));
    expect(await readTrackedWallets(database({ wallet_addresses: rows }, {}, 30).db)).toHaveLength(135);
  });
  it("reads exact conditions across mixed hex casing and preserves competing registered claims", async () => {
    const condition = `0x${"ab".repeat(32)}`;
    const mixed = `0x${"aB".repeat(32)}`;
    const { db } = database({
      match_market_links: [
        { id: "a", match_id: "first", condition_id: condition },
        { id: "b", match_id: "second", condition_id: mixed },
      ],
      wallet_trades: [{ id: "trade", condition_id: mixed, timestamp: date }],
    });
    expect((await readConditionClaims(db, [condition])).map((r) => r.match_id)).toEqual([
      "first",
      "second",
    ]);
    expect((await readMatchTrades(db, condition)).map((r: any) => r.id)).toEqual(["trade"]);
  });

  it("returns individual alerts when the link lookup fails", async () => {
    const { db } = database(
      { trade_anomalies: [{ id: "a", condition_id: "condition", resolved: false }] },
      { match_market_links: { message: "unavailable" } },
    );
    expect(await readIndividualTerminalAnomalies(db)).toMatchObject({
      rows: [{ id: "a" }],
      links: [],
      linkReadFailed: true,
    });
  });
});

describe("Live Matches — proofs from shared batched source rows", () => {
  const asOf = "2026-11-22T12:00:00.000Z";
  const condition = `0x${"ab".repeat(32)}`;
  const mixedCondition = `0x${"aB".repeat(32)}`;
  const rows = [
    { id: "m1", marketLinks: [{ condition_id: condition }] },
    { id: "m2", marketLinks: [] },
  ];
  const claim = { condition_id: condition, match_id: "m1" };
  const alerts = {
    rows: [] as Array<{
      id: string;
      condition_id: string;
      match_id: string | null;
      detected_at: string;
    }>,
    links: [],
    linkReadFailed: false,
  };
  it("uses registered, unique condition identities and the same 24h stored trade cut", () => {
    const projected = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      asOf,
      alertReport: alerts,
      trades: [
        { id: "a", condition_id: mixedCondition, timestamp: "2026-11-22T11:00:00Z" },
        { id: "a", condition_id: mixedCondition, timestamp: "2026-11-22T11:00:00Z" },
        { id: "old", condition_id: condition, timestamp: "2026-11-21T11:59:59Z" },
        { id: "future", condition_id: condition, timestamp: "2026-11-22T12:00:01Z" },
      ],
    });
    expect(projected.get("m1")).toMatchObject({
      market: { state: "present", conditions: [{ conditionId: condition, source: "registered" }] },
      activity: { state: "present", count: 1 },
      alerts: { state: "none", count: 0 },
    });
    expect(projected.get("m2")).toMatchObject({
      market: { state: "unconfirmed" },
      activity: { state: "unknown", count: null },
    });
  });
  it("uses manually verified session links but rejects competing claims outside the displayed matches", () => {
    const input = {
      matches: rows,
      registeredClaims: [] as Array<typeof claim>,
      verifiedLinks: [claim],
      trades: [],
      alertReport: alerts,
      asOf,
    };
    expect(projectTerminalMatchEvidence(input).get("m1")?.market.conditions[0]).toMatchObject({
      source: "session",
    });
    input.registeredClaims = [{ condition_id: mixedCondition, match_id: "outside-the-100" }];
    const result = projectTerminalMatchEvidence(input).get("m1")!;
    expect(result.market).toMatchObject({
      state: "conflict",
      conditions: [],
      conflicts: [condition],
    });
    expect(result.activity).toEqual({ state: "unknown", count: null });
  });
  it("does not promote stale cache or missing/error source rows to confirmation or measured zero", () => {
    const missingClaims = projectTerminalMatchEvidence({
      matches: rows,
      verifiedLinks: [claim],
      trades: [],
      alertReport: alerts,
      asOf,
    }).get("m1")!;
    expect(missingClaims).toMatchObject({
      market: { state: "unknown" },
      activity: { count: null },
      alerts: { count: null },
    });
    const missingSources = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      asOf,
    }).get("m1")!;
    expect(missingSources.activity).toEqual({ state: "unknown", count: null });
    expect(missingSources.alerts).toEqual({ state: "unknown", count: null });
    const completeEmptyCut = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      trades: [],
      alertReport: alerts,
      asOf,
    }).get("m1")!;
    expect(completeEmptyCut.activity).toEqual({ state: "none", count: 0 });
  });
  it("attributes an actual direct alert FK even without a market and never substitutes a stored score", () => {
    const report = {
      ...alerts,
      rows: [
        { id: "alert", condition_id: "unlinked-condition", match_id: "m2", detected_at: asOf },
      ],
    };
    const result = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [],
      trades: [],
      alertReport: report,
      asOf,
    });
    expect(result.get("m2")).toMatchObject({
      market: { state: "unconfirmed" },
      alerts: { state: "present", count: 1 },
    });
    expect(result.get("m1")?.alerts).toEqual({ state: "none", count: 0 });
  });
  it("refuses conflicting alert ownership and preserves failed associations as unknown", () => {
    const report = {
      ...alerts,
      rows: [{ id: "alert", condition_id: condition, match_id: "m2", detected_at: asOf }],
    };
    const result = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      alertReport: report,
      asOf,
    });
    expect(result.get("m1")?.alerts.count).toBeNull();
    expect(result.get("m2")?.alerts.count).toBeNull();
    const failed = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      alertReport: { ...report, linkReadFailed: true },
      asOf,
    });
    expect(failed.get("m1")?.alerts).toEqual({ state: "unknown", count: null });
  });
  it("does not understate activity when a matching stored row has an invalid timestamp", () => {
    const result = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [claim],
      asOf,
      trades: [{ id: "invalid", condition_id: condition, timestamp: "invalid" }],
    });
    expect(result.get("m1")?.activity).toEqual({ state: "unknown", count: null });
  });
  it("does not treat arbitrary condition text from schema 0180 as an unambiguous market identity", () => {
    const invalid = { condition_id: "not-an-on-chain-condition", match_id: "m1" };
    const result = projectTerminalMatchEvidence({
      matches: rows,
      registeredClaims: [invalid],
      verifiedLinks: [invalid],
      trades: [],
      alertReport: alerts,
      asOf,
    }).get("m1")!;
    expect(result.market).toMatchObject({
      state: "unknown",
      conditions: [],
      invalidConditions: [invalid.condition_id],
    });
    expect(result.activity).toEqual({ state: "unknown", count: null });
  });
  it("preserves an official cache URL only after checking its exact origin and event path", () => {
    const project = (marketUrl: string) =>
      projectTerminalMatchEvidence({
        matches: rows,
        registeredClaims: [],
        verifiedLinks: [{ ...claim, marketUrl }],
        asOf,
      }).get("m1")!.market.conditions[0];
    expect(
      project("https://polymarket.com/event/real-market?tracking=discarded#ignored")?.marketUrl,
    ).toBe("https://polymarket.com/event/real-market");
    for (const unsafe of [
      "https://polymarket.com.evil.test/event/market",
      "http://polymarket.com/event/market",
      "https://user@polymarket.com/event/market",
      "https://polymarket.com/event/a%2Fb",
      "https://polymarket.com/settings",
      "javascript:alert(1)",
    ])
      expect(project(unsafe)?.marketUrl).toBeUndefined();
  });
});
