import { describe, expect, it } from "vitest";
import { tickDraft, tickInterval } from "./odds-ticks.server";

const now = Date.parse("2026-11-06T12:00:00Z");

describe("polymarket odds ticks", () => {
  it("ticks every 20 min until the last hour, then every 5 min", () => {
    expect(tickInterval(now + 5 * 3600_000, now)).toBe(20 * 60_000);
    expect(tickInterval(now + 30 * 60_000, now)).toBe(5 * 60_000);
  });
  it("keeps only open books observed before kickoff", () => {
    const m = { id: "m1", team1_id: "a", team2_id: "b", scheduled_at: "2026-11-06T14:00:00Z" };
    const q: any = { matchId: "m1", status: "open", resolved: false, marketId: "pm1", marketUrl: "https://polymarket.com/x",
      capturedAt: "2026-11-06T12:00:00Z", team1: { ask: 0.6, bid: 0.58 }, team2: { ask: 0.42, bid: 0.4 }, tradeable: true, liquidity: "tradeable" };
    expect(tickDraft(m, q)).toMatchObject({ match_id: "m1", team1_ask: 0.6, team2_ask: 0.42 });
    expect(tickDraft(m, { ...q, capturedAt: "2026-11-06T14:01:00Z" })).toBeNull();
    expect(tickDraft(m, { ...q, status: "suspended" })).toBeNull();
  });
});
