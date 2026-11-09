import { describe, expect, it } from "vitest";
import { closeP1For, closePForTeam, closeSourceCounts, closingFromTicks, closingPrices, tickWindowFilter, type CloseQuote } from "./market-close";

const START = "2026-11-09T15:00:00.000Z";
const at = (minBefore: number) => new Date(Date.parse(START) - minBefore * 60_000).toISOString();
const q = (minBefore: number, b: Partial<CloseQuote> = {}): CloseQuote => ({
  id: 100 - minBefore, match_id: "m", observed_at: at(minBefore), tradeable: true, team1_id: "A", team2_id: "B",
  team1_ask: 0.62, team1_bid: 0.58, team2_ask: 0.42, team2_bid: 0.38, ...b,
});

describe("closingFromTicks", () => {
  it("takes the last tradeable two-sided tick before the REAL start and de-vigs it", () => {
    const c = closingFromTicks([q(25), q(5, { team1_ask: 0.66, team1_bid: 0.64, team2_ask: 0.36, team2_bid: 0.34 }), q(15)], START)!;
    expect(c.source).toBe("tick");
    expect(c.observedAt).toBe(at(5));
    expect(c.p1).toBeCloseTo(0.65 / (0.65 + 0.35), 12);
  });
  it("ignores ticks at/after the start, older than 30 min, non-tradeable or with a spread > 0,10", () => {
    expect(closingFromTicks([q(0), q(-5)], START)).toBeNull();
    expect(closingFromTicks([q(31)], START)).toBeNull();
    expect(closingFromTicks([q(5, { tradeable: false })], START)).toBeNull();
    expect(closingFromTicks([q(5, { team1_ask: 0.75, team1_bid: 0.6 })], START)).toBeNull();
    // the wide-spread last tick is skipped; the previous real book is the close
    expect(closingFromTicks([q(10), q(5, { team2_ask: 0.5, team2_bid: 0.3 })], START)!.observedAt).toBe(at(10));
  });
  it("uses the real start, not the kickoff the tick was taken for (late start)", () => {
    const late = new Date(Date.parse(START) + 2 * 3600_000).toISOString();
    expect(closingFromTicks([q(5)], late)).toBeNull(); // 2h05 before the real start: not a close
    expect(closingFromTicks([q(-110)], late)!.source).toBe("tick");
  });
  it("breaks equal timestamps by id", () => {
    const c = closingFromTicks([q(5, { id: 1 }), q(5, { id: 2, team1_ask: 0.7, team1_bid: 0.68, team2_ask: 0.32, team2_bid: 0.3 })], START)!;
    expect(c.p1).toBeCloseTo(0.69 / (0.69 + 0.31), 12);
  });
});

describe("closingPrices", () => {
  it("falls back to the T-30 snapshot only without a tick close, labelled", () => {
    const fixtures = [{ id: "m", scheduled_at: START }, { id: "n", scheduled_at: START }, { id: "z", scheduled_at: null }];
    const snaps = [q(20, { match_id: "m" }), q(20, { match_id: "n", tradeable: true }), q(1, { match_id: "n", observed_at: START })];
    const out = closingPrices(fixtures, [q(5)], snaps);
    expect(out.get("m")!.source).toBe("tick");
    expect(out.get("n")!.source).toBe("snapshot_t30");
    expect(out.get("n")!.observedAt).toBe(at(20)); // the snapshot at the start is ignored
    expect(out.has("z")).toBe(false);
    expect(closeSourceCounts(out.values())).toEqual({ tick: 1, snapshot_t30: 1 });
  });
  it("orients by team ids", () => {
    const c = closingFromTicks([q(5)], START)!;
    expect(closeP1For(c, "B", "A")).toBeCloseTo(1 - c.p1, 12);
    expect(closeP1For(c, "A", "X")).toBeNull();
    expect(closePForTeam(c, "B")).toBeCloseTo(1 - c.p1, 12);
    expect(closePForTeam(c, "X")).toBeNull();
  });
});

describe("tickWindowFilter", () => {
  it("reads only each fixture's close window", () => {
    const id = "0b0e7c39-1d1e-4a4a-9d55-0f6f8f1d2a10";
    expect(tickWindowFilter([{ id, scheduled_at: START }])).toBe(
      `and(match_id.eq.${id},observed_at.gte."2026-11-09T14:30:00.000Z",observed_at.lt."2026-11-09T15:00:00.000Z")`);
    expect(() => tickWindowFilter([{ id: "x),or(", scheduled_at: START }])).toThrow();
  });
});
