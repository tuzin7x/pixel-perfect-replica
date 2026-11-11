import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  ARENA_LEDGER_VERSION,
  ARENA_LIVE_MIN_ODD,
  arenaPickErrorMessage,
  arenaMarketSnapshot,
  arenaPickWindow,
  arenaSettlement,
  isValidIdempotencyKey,
  isValidStake,
} from "./ledger-rules";
import { settleArenaPicks } from "../arena-picks.server";
import { dayKey } from "../format";
import type { QuoteResult } from "../polymarket/market-data";

const A = "11111111-1111-1111-1111-111111111111",
  B = "22222222-2222-2222-2222-222222222222";
const KO = "2026-11-10T18:00:00.000Z";
const up = { status: "upcoming", scheduled_at: KO, format: "BO3", team1_id: A, team2_id: B };

describe("Arena Polymarket quote provenance", () => {
  const observedAt = Date.parse("2026-11-03T21:03:00.000Z");
  const now = observedAt + 1_500;
  const q = {
    matchId: "match-123",
    capturedAt: new Date(observedAt).toISOString(),
    feed: "rest",
    status: "open",
    liquidity: "tradeable",
    tradeable: true,
    team1: { decimalOdds: 1.8 },
    team2: { decimalOdds: 2.3 },
  } as QuoteResult;
  it("records the real observation time for either selected side", () => {
    expect(arenaMarketSnapshot(q, "match-123", A, A, B, now)).toEqual({
      odds: 1.8, capturedAt: "2026-11-03T21:03:00.000Z",
    });
    expect(arenaMarketSnapshot(q, "match-123", B, A, B, now)).toEqual({
      odds: 2.3, capturedAt: q.capturedAt,
    });
  });
  it("rejects wrong matches, wrong teams, stale and future-dated snapshots", () => {
    const none = { odds: null, capturedAt: null };
    expect(arenaMarketSnapshot(q, "other-match", A, A, B, now)).toEqual(none);
    expect(arenaMarketSnapshot(q, "match-123", "unknown", A, B, now)).toEqual(none);
    expect(arenaMarketSnapshot({ ...q, capturedAt: new Date(now - 121_000).toISOString() }, "match-123", A, A, B, now)).toEqual(none);
    expect(arenaMarketSnapshot({ ...q, capturedAt: new Date(now + 6_000).toISOString() }, "match-123", A, A, B, now)).toEqual(none);
  });
  it("does not record suspended or non-tradeable market quotes", () => {
    const none = { odds: null, capturedAt: null };
    expect(arenaMarketSnapshot({ ...q, status: "suspended" }, "match-123", A, A, B, now)).toEqual(none);
    expect(arenaMarketSnapshot({ ...q, tradeable: false }, "match-123", A, A, B, now)).toEqual(none);
    expect(arenaMarketSnapshot({ ...q, liquidity: "wide_spread" }, "match-123", A, A, B, now)).toEqual(none);
  });
});

describe("daily Coins day boundaries in Brasília time", () => {
  it("does not reset the reward at midnight UTC", () => {
    expect(dayKey("2026-11-04T02:59:59.000Z", "America/Sao_Paulo")).toBe("2026-11-03");
    expect(dayKey("2026-11-04T03:00:00.000Z", "America/Sao_Paulo")).toBe("2026-11-04");
  });
  it("returns ISO calendar dates independent of input date type", () => {
    const stamp = "2026-11-03T12:34:56.000Z";
    expect(dayKey(stamp)).toBe("2026-11-03");
    expect(dayKey(new Date(stamp))).toBe("2026-11-03");
    expect(dayKey(stamp, "Asia/Tokyo")).toBe("2026-11-03");
  });
});

describe("arena pick window (ledger v3: open until the series ends)", () => {
  it("is open before kickoff, after the planned kickoff and while live", () => {
    expect(ARENA_LEDGER_VERSION).toBe("arena-ledger-v3");
    expect(ARENA_LIVE_MIN_ODD).toBe(1.05);
    expect(arenaPickWindow(up, Date.parse(KO) - 300_001)).toEqual({ open: true, live: false });
    expect(arenaPickWindow(up, Date.parse(KO) - 1)).toEqual({ open: true, live: false });
    expect(arenaPickWindow(up, Date.parse(KO) + 60_000)).toEqual({ open: true, live: true });
    expect(arenaPickWindow({ ...up, status: "live" }, 0)).toEqual({ open: true, live: true });
  });
  it("refuses finished/postponed/cancelled fixtures, missing time, teams or format", () => {
    for (const status of ["finished", "postponed", "cancelled"])
      expect(arenaPickWindow({ ...up, status }, 0).open).toBe(false);
    expect(arenaPickWindow({ ...up, scheduled_at: null }, 0).open).toBe(false);
    expect(arenaPickWindow({ ...up, team2_id: A }, 0).open).toBe(false);
    expect(arenaPickWindow({ ...up, format: null }, 0).open).toBe(false);
  });
});

describe("input validation", () => {
  it("accepts only 5/10/25/50/100 virtual Coins", () => {
    expect([1, 5, 37, 100, 5000, 1_000_000].every(isValidStake)).toBe(true);
    expect([0, 2.5, -1, "10", 1_000_001, NaN].some(isValidStake)).toBe(false);
  });
  it("requires a 16–64 char idempotency key without injection characters", () => {
    expect(isValidIdempotencyKey(crypto.randomUUID())).toBe(true);
    expect(isValidIdempotencyKey("short")).toBe(false);
    expect(isValidIdempotencyKey("a".repeat(20) + "';--")).toBe(false);
  });
  it("maps DB errors to pt-BR without leaking internals", () => {
    expect(arenaPickErrorMessage({ message: "arena_cutoff_passed" })).toMatch(/5 minutos/);
    expect(
      arenaPickErrorMessage({ code: "42501", message: "new row violates row-level security" }),
    ).toMatch(/permissão/);
    expect(arenaPickErrorMessage({ message: "relation secret_xyz" })).not.toMatch(/secret/);
  });
});

const pick = {
  picked_team_id: A,
  scheduled_at: KO,
  created_at: "2026-11-10T12:00:00.000Z",
  team1_id: A,
  team2_id: B,
};
const m = (o: object) => ({
  status: "finished",
  format: "BO3",
  scheduled_at: KO,
  team1_id: A,
  team2_id: B,
  team1_score: 2,
  team2_score: 1,
  ...o,
});

describe("arena settlement (official result only)", () => {
  it("won/lost only from a finished, consistent official score", () => {
    expect(arenaSettlement(pick, m({}))).toEqual({
      action: "settle",
      outcome: "won",
      winnerTeamId: A,
    });
    expect(arenaSettlement(pick, m({ team1_score: 0, team2_score: 2 }))).toEqual({
      action: "settle",
      outcome: "lost",
      winnerTeamId: B,
    });
    expect(arenaSettlement(pick, m({ team1_score: 1, team2_score: 1 })).action).toBe("wait");
  });
  it("postponed waits; cancelled voids; changed opponent voids", () => {
    expect(
      arenaSettlement(pick, m({ status: "postponed", team1_score: null, team2_score: null }))
        .action,
    ).toBe("wait");
    expect(arenaSettlement(pick, m({ status: "cancelled" })).action).toBe("void");
    expect(
      arenaSettlement(pick, m({ team2_id: "33333333-3333-3333-3333-333333333333" })).action,
    ).toBe("void");
  });
  it("a pick of an older ledger recorded at/after kickoff is never scored", () => {
    expect(arenaSettlement({ ...pick, created_at: KO }, m({}))).toEqual({
      action: "void",
      reason: "recorded_after_kickoff",
    });
    expect(arenaSettlement({ ...pick, created_at: KO, rules_version: "arena-ledger-v2" }, m({})).action).toBe("void");
  });
  it("a live pick (ledger v3) is settled by the official result even when the kickoff time moved", () => {
    const live = { ...pick, created_at: new Date(Date.parse(KO) + 20 * 60_000).toISOString(), rules_version: "arena-ledger-v3" };
    const done = m({ scheduled_at: new Date(Date.parse(KO) + 7 * 3600_000).toISOString() });
    const d = arenaSettlement(live, done);
    expect(d.action).toBe("settle");
    expect(arenaSettlement(live, m({ status: "live" })).action).toBe("wait");
    expect(arenaSettlement(live, m({ status: "cancelled" }))).toEqual({ action: "void", reason: "cancelled" });
    expect(arenaSettlement(live, m({ team2_id: "33333333-3333-3333-3333-333333333333" }))).toEqual({ action: "void", reason: "team_reassigned" });
  });
});

function fakeDb(picks: any[], matches: any[]) {
  const updates: any[] = [];
  const q = (table: string) => {
    const f: any[] = [];
    let patch: any = null;
    const b: any = {
      select: () => b,
      eq: (c: string, v: any) => (f.push((r: any) => r[c] === v), b),
      lt: () => b,
      lte: (c: string, v: string) => (f.push((r: any) => r[c] <= v), b),
      gt: (c: string, v: string) => (f.push((r: any) => r[c] > v), b),
      in: (c: string, v: any[]) => (f.push((r: any) => v.includes(r[c])), b),
      order: () => b,
      or: () => (f.push(() => false), b),
      limit: () => b,
      update: (p: any) => ((patch = p), b),
      then: (res: any) => {
        const src = table === "arena_picks" ? picks : matches;
        const rows = src.filter((r) => f.every((fn) => fn(r)));
        if (patch) {
          rows.forEach((r) => Object.assign(r, patch));
          updates.push(...rows.map((r) => r.id));
        }
        return Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(res);
      },
    };
    return b;
  };
  return { db: { from: q }, updates };
}

describe("settleArenaPicks", () => {
  it("is idempotent: a second run changes nothing", async () => {
    vi.useRealTimers();
    const picks = [{ id: "p1", match_id: "m1", ...pick, outcome: "pending" }];
    const { db, updates } = fakeDb(picks, [{ id: "m1", ...m({}) }]);
    const first = await settleArenaPicks(db, "2026-11-11T00:00:00.000Z");
    expect(first.settled).toBe(1);
    expect(picks[0]!.outcome).toBe("won");
    const second = await settleArenaPicks(db, "2026-11-11T00:00:00.000Z");
    expect(second.settled + second.voided).toBe(0);
    expect(updates).toEqual(["p1"]);
  });
  it("voids an officially cancelled future fixture but never gives W/L before kickoff", async () => {
    const picks = [
      { id: "p2", match_id: "m2", ...pick, outcome: "pending" },
      { id: "p3", match_id: "m3", ...pick, outcome: "pending" },
    ];
    const { db } = fakeDb(picks, [
      { id: "m2", ...m({ status: "cancelled" }) },
      { id: "m3", ...m({ status: "upcoming", team1_score: null, team2_score: null }) },
    ]);
    const r = await settleArenaPicks(db, "2026-11-10T10:00:00.000Z");
    expect(r.voided).toBe(1);
    expect(picks.map((p) => p.outcome)).toEqual(["void", "pending"]);
  });
});

describe("arena ledger migration guarantees", () => {
  const sql = readFileSync("drizzle/migrations/0014_arena_picks_ledger.sql", "utf8");
  it("grants users only SELECT/INSERT and no anon access", () => {
    expect(sql).toMatch(/GRANT SELECT, INSERT ON public\.arena_picks TO authenticated;/);
    expect(sql).not.toMatch(/arena_picks TO anon/);
    expect(sql).not.toMatch(/GRANT[^;]*(UPDATE|DELETE)[^;]*arena_picks TO authenticated/);
  });
  it("owner-only policies and server-stamped fields", () => {
    expect(sql).toMatch(/USING \(auth\.uid\(\) = user_id\)/);
    expect(sql).toMatch(/WITH CHECK \(auth\.uid\(\) = user_id\)/);
    for (const f of [
      "NEW.created_at := now()",
      "NEW.outcome := 'pending'",
      "NEW.odds_decimal := NULL",
      "NEW.scheduled_at := m.scheduled_at",
    ])
      expect(sql).toContain(f);
  });
});

describe("arena ledger default privileges", () => {
  it("revokes default UPDATE/DELETE from authenticated (migration 0015)", () => {
    const sql = readFileSync(
      "drizzle/migrations/0015_arena_picks_revoke_default_privs.sql",
      "utf8",
    );
    expect(sql).toMatch(/REVOKE ALL ON public\.arena_picks FROM authenticated, anon;/);
    expect(sql).toMatch(/GRANT SELECT, INSERT ON public\.arena_picks TO authenticated;/);
  });
});
