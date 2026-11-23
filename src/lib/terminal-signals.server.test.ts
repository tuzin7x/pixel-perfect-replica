import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "./pro-terminal-readers";
import {
  captureTerminalInitialSignal,
  readTerminalMoneyMove,
  readTerminalSignalEvaluation,
  readTerminalSignals,
} from "./terminal-signals.server";
import { buildInitialSignal } from "@/features/terminal/lib/terminal-initial-signal";

const catalog = vi.hoisted(() => ({ readLinks: vi.fn() }));
vi.mock("./terminal-market-links.server", () => ({ readVerifiedTerminalLinks: catalog.readLinks }));

type Step = [name: string, ...args: unknown[]];
type Result = { data?: unknown; error?: { code: string } | null };
function mockDb(reply: (name: string, steps: Step[]) => Result) {
  const calls: { table: string; steps: Step[] }[] = [];
  const from = vi.fn((table: string) => {
    const steps: Step[] = [];
    calls.push({ table, steps });
    const reader = {
      then: (resolve: (result: Result) => unknown) =>
        Promise.resolve(reply(table, steps)).then(resolve),
    };
    for (const op of [
      "select",
      "eq",
      "ilike",
      "lt",
      "lte",
      "gt",
      "gte",
      "order",
      "limit",
      "in",
      "maybeSingle",
      "upsert",
    ]) {
      Object.assign(reader, {
        [op]: (...args: unknown[]) => {
          steps.push([op, ...args]);
          return reader;
        },
      });
    }
    return reader;
  });
  return { db: { from } as unknown as Db, from, calls };
}

const t = (minute: number) => new Date(Date.UTC(2026, 10, 22, 12, minute)).toISOString();
const condition = `0x${"a".repeat(64)}`;
const fixture = {
  id: "match",
  status: "upcoming" as const,
  scheduled_at: t(30),
  format: "BO3" as const,
  team1_id: "one",
  team2_id: "two",
};
const market = {
  match_id: fixture.id,
  condition_id: condition,
  marketId: "700",
  eventId: "400",
  marketStartAt: t(25),
  outcomes: ["One", "Two"] as const,
  match: { id: fixture.id, team1_name: "One", team2_name: "Two" },
  marketUrl: "https://polymarket.com/event/cs2-one-two",
};
const opening = {
  id: 1,
  match_id: "match",
  market_id: market.marketId,
  source: "polymarket",
  source_id: "polymarket",
  scheduled_at: t(30),
  team1_id: "one",
  team2_id: "two",
  tradeable: true,
  observed_at: t(0),
  fetched_at: t(0),
  team1_bid: 0.49,
  team1_ask: 0.51,
  team2_bid: 0.49,
  team2_ask: 0.51,
};
const quote = {
  ...opening,
  id: 2,
  observed_at: t(9),
  fetched_at: t(9),
  team1_bid: 0.58,
  team1_ask: 0.6,
  team2_bid: 0.4,
  team2_ask: 0.42,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(t(10)));
  vi.stubEnv("TERMINAL_SIGNALS_RECORDING_ENABLED", "true");
  catalog.readLinks.mockResolvedValue({ links: [market] });
});

describe("Terminal signal evaluation reads", () => {
  it("returns no metrics when the ledger has no records, with both time bounds and the active version", async () => {
    const sql = mockDb(() => ({ data: [] }));
    const result = await readTerminalSignalEvaluation(sql.db, 7);
    expect(result).toMatchObject({
      status: "ready",
      version: "initial-price-v1",
      report: { recorded: 0, hitRate: null, signalBrier: null, paper: null },
    });
    expect(sql.calls).toEqual([
      {
        table: "terminal_initial_signals",
        steps: [
          ["select", "*"],
          ["eq", "rule_version", "initial-price-v1"],
          ["gte", "recorded_at", "2026-11-15T12:10:00.000Z"],
          ["lte", "recorded_at", t(10)],
          ["order", "recorded_at"],
          ["order", "condition_id"],
          ["limit", 501],
        ],
      },
    ]);
  });

  it("withholds an evaluation when the schema is absent or the period exceeds the cap", async () => {
    const missing = mockDb(() => ({ error: { code: "PGRST205" } }));
    const overflow = mockDb(() => ({ data: Array.from({ length: 501 }, () => ({})) }));
    expect(await readTerminalSignalEvaluation(missing.db, 30)).toEqual({ status: "unavailable" });
    expect(await readTerminalSignalEvaluation(overflow.db, 90)).toEqual({
      status: "limit",
      limit: 500,
    });
    expect(overflow.from).toHaveBeenCalledTimes(1);
  });

  it("compares a frozen signal with its exactly matched official result using read-only queries", async () => {
    const signal = buildInitialSignal({
      fixture,
      link: market,
      opening,
      quote,
      now: Date.parse(t(10)),
    })!;
    vi.setSystemTime(new Date(t(60)));
    const sql = mockDb((table) => ({
      data:
        table === "terminal_initial_signals"
          ? [{ ...signal, recorded_at: t(10) }]
          : [
              {
                ...fixture,
                status: "finished",
                updated_at: t(50),
                team1_score: 2,
                team2_score: 1,
                winner_team_id: "one",
              },
            ],
    }));
    expect(await readTerminalSignalEvaluation(sql.db, 30)).toMatchObject({
      status: "ready",
      report: { recorded: 1, evaluated: 1, hits: 1, hitRate: 1, openingBrier: 0.25, paper: null },
    });
    expect(sql.calls.map((call) => call.table)).toEqual(["terminal_initial_signals", "matches"]);
    expect(sql.calls[1]?.steps).toContainEqual(["in", "id", [fixture.id]]);
    expect(sql.calls.every((call) => call.steps[0]?.[0] === "select")).toBe(true);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Signal Center storage and capture", () => {
  // 2026-11-23 (dona, seção 13): recording is on by default; only an explicit "false" stops it.
  it("is disabled by TERMINAL_SIGNALS_RECORDING_ENABLED=false and then executes no reads or writes", async () => {
    vi.stubEnv("TERMINAL_SIGNALS_RECORDING_ENABLED", "false");
    const sql = mockDb(() => ({}));
    expect(await captureTerminalInitialSignal(sql.db, sql.db, fixture.id)).toEqual({
      status: "disabled",
    });
    expect(sql.from).not.toHaveBeenCalled();
    expect(catalog.readLinks).not.toHaveBeenCalled();
  });

  it("reports the pending schema without claiming a zero signal history", async () => {
    const sql = mockDb(() => ({ error: { code: "PGRST205" } }));
    expect(await readTerminalSignals(sql.db)).toEqual({ status: "unavailable" });
  });

  it("records with ignoreDuplicates and reuses the same market record after a race", async () => {
    let reads = 0;
    const member = mockDb((table) => ({
      data: table === "matches" ? fixture : ++reads > 1 ? { match_id: fixture.id } : null,
    }));
    const admin = mockDb((table, steps) => ({
      data:
        table === "terminal_initial_signals"
          ? []
          : [
              steps.some(
                ([op, field, value]) => op === "eq" && field === "tradeable" && value === true,
              )
                ? opening
                : quote,
            ],
    }));
    expect(await captureTerminalInitialSignal(member.db, admin.db, fixture.id)).toEqual({
      status: "already_recorded",
    });
    const draft = admin.calls.find((call) => call.table === "terminal_initial_signals");
    expect(draft?.steps[0]).toEqual([
      "upsert",
      expect.objectContaining({
        score: 90,
        book_price: 0.6,
        condition_id: condition,
        selected_team_id: "one",
        opening_tick_id: 1,
        quote_tick_id: 2,
      }),
      { ignoreDuplicates: true, onConflict: "condition_id" },
    ]);
    expect(draft?.steps[0]?.[1]).not.toHaveProperty("recorded_at");
  });

  it("refuses the most recent untradeable tick instead of reusing an older price", async () => {
    const member = mockDb((table) => ({ data: table === "matches" ? fixture : null }));
    const admin = mockDb((_table, steps) => ({
      data: [
        steps.some((step) => step[1] === "tradeable") ? opening : { ...quote, tradeable: false },
      ],
    }));
    expect(await captureTerminalInitialSignal(member.db, admin.db, fixture.id)).toEqual({
      status: "unobserved",
    });
    expect(admin.calls.map((call) => call.table)).toEqual([
      "polymarket_odds_ticks",
      "polymarket_odds_ticks",
    ]);
  });

  it("reads Money Move only after the recorded signal and within the earlier kickoff for prices", async () => {
    const member = mockDb((table) => ({
      data:
        table === "terminal_initial_signals"
          ? {
              ...fixture,
              match_id: fixture.id,
              market_id: market.marketId,
              market_start_at: t(25),
              recorded_at: t(8),
            }
          : [],
    }));
    const admin = mockDb(() => ({ data: [] }));
    expect(await readTerminalMoneyMove(member.db, admin.db, condition)).toEqual({
      status: "ready",
      trades: [],
      quotes: [],
      limited: false,
    });
    const trades = member.calls.find((call) => call.table === "wallet_trades");
    expect(trades?.steps).toContainEqual(["gt", "timestamp", t(8)]);
    expect(trades?.steps).toContainEqual(["ilike", "condition_id", condition]);
    expect(admin.calls[0]?.steps).toContainEqual(["gt", "observed_at", t(8)]);
    expect(admin.calls[0]?.steps).toContainEqual(["lt", "observed_at", t(25)]);
  });
});
