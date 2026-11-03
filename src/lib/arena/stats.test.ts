import { describe, expect, it } from "vitest";
import { computeArenaStats, filterArenaPicks, inPeriod } from "./stats";
import { settleArenaPicks } from "../arena-picks.server";

const NOW = Date.parse("2026-11-03T18:00:00.000Z");
const day = 86400_000;
const p = (
  outcome: any,
  format: string,
  stakeCoins: number,
  daysAgo = 1,
  odds: number | null = null,
) => ({
  outcome,
  format,
  stakeUnits: 1,
  stakeCoins,
  odds,
  oddsStatus: odds ? "polymarket_ref" : "sem_odds",
  scheduledAt: new Date(NOW - daysAgo * day).toISOString(),
});

describe("arena private stats", () => {
  const picks = [
    p("won", "BO3", 10, 1, 2.5),
    p("won", "BO1", 5),
    p("lost", "BO3", 25),
    p("void", "BO5", 50),
    p("pending", "BO3", 10, -1),
  ];
  const s = computeArenaStats(picks);
  it("hit rate = won / (won + lost); void and pending excluded from denominator", () => {
    expect(s.resolved).toBe(3);
    expect(s.hitRate).toBeCloseTo(2 / 3);
    expect([s.won, s.lost, s.void, s.pending, s.total]).toEqual([2, 1, 1, 1, 5]);
  });
  it("Coins: won = profit (stake × odd − stake; fixed 2,00× without odd), lost = stake, void counts nowhere", () => {
    expect([s.unitsWon, s.unitsLost, s.unitsPending]).toEqual([15 + 5, 25, 10]);
  });
  it("breaks down by BO1/BO3/BO5 with their own denominators", () => {
    expect(s.byFormat.BO3.hitRate).toBe(0.5);
    expect(s.byFormat.BO1.hitRate).toBe(1);
    expect(s.byFormat.BO5.hitRate).toBeNull();
    expect(s.byFormat.BO5.void).toBe(1);
  });
  it("net Coins = profit − losses over resolved picks only", () => {
    expect(s.netUnits).toBe(-5);
    expect(computeArenaStats([]).netUnits).toBeNull();
    expect(computeArenaStats([]).hitRate).toBeNull();
  });
  it("period filters by official kickoff and result/format filters combine", () => {
    expect(inPeriod(p("won", "BO3", 1, 8), "7d", NOW)).toBe(false);
    expect(inPeriod(p("won", "BO3", 1, 6), "7d", NOW)).toBe(true);
    const old = [...picks, p("lost", "BO3", 1, 40)];
    expect(filterArenaPicks(old, { period: "30d", result: "all" }, NOW)).toHaveLength(5);
    expect(
      filterArenaPicks(old, { period: "all", result: "lost", format: "BO3" }, NOW),
    ).toHaveLength(2);
  });
});

describe("arena settlement idempotency under concurrency", () => {
  it("two simultaneous runs settle a pick exactly once", async () => {
    const KO = "2026-11-02T18:00:00.000Z";
    const rows: any[] = [
      {
        id: "p1",
        match_id: "m1",
        team1_id: "A",
        team2_id: "B",
        picked_team_id: "A",
        scheduled_at: KO,
        created_at: "2026-11-02T10:00:00.000Z",
        outcome: "pending",
      },
    ];
    const match = {
      id: "m1",
      status: "finished",
      format: "BO3",
      scheduled_at: KO,
      team1_id: "A",
      team2_id: "B",
      team1_score: 2,
      team2_score: 0,
    };
    let writes = 0;
    const from = (t: string) => {
      const f: ((r: any) => boolean)[] = [];
      let patch: any = null;
      const b: any = {
        select: () => b,
        order: () => b,
        limit: () => b,
        or: () => (f.push(() => false), b),
        eq: (c: string, v: any) => (f.push((r) => r[c] === v), b),
        lte: (c: string, v: any) => (f.push((r) => r[c] <= v), b),
        gt: (c: string, v: any) => (f.push((r) => r[c] > v), b),
        in: (c: string, v: any[]) => (f.push((r) => v.includes(r[c])), b),
        update: (x: any) => ((patch = x), b),
        then: async (res: any) => {
          await new Promise((r) => setTimeout(r, 0)); // interleave the two runs
          const src = t === "arena_picks" ? rows : [match];
          const hit = src.filter((r) => f.every((fn) => fn(r)));
          if (patch) {
            hit.forEach((r) => Object.assign(r, patch));
            writes += hit.length;
          }
          return res({ data: hit.map((r) => ({ ...r })), error: null });
        },
      };
      return b;
    };
    const db = { from };
    const [a, b] = await Promise.all([
      settleArenaPicks(db, "2026-11-03T00:00:00.000Z"),
      settleArenaPicks(db, "2026-11-03T00:00:00.000Z"),
    ]);
    expect(a.settled + b.settled).toBe(1);
    expect(writes).toBe(1);
    expect(rows[0].outcome).toBe("won");
  });
});
