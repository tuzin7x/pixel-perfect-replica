import { describe, expect, it } from "vitest";
import { ML_DISPATCH_COOLDOWN_MS, shouldDispatchMl } from "./scheduled-research.server";

const now = Date.parse("2026-11-06T12:00:00Z");
const ago = (m: number) => new Date(now - m * 60_000).toISOString();
describe("ML backup dispatch", () => {
  it("dispatches only when predictions are stale, the cooldown passed and a token exists", () => {
    expect(shouldDispatchMl(ago(240), null, now, true)).toBe(true);
    expect(shouldDispatchMl(ago(30), null, now, true)).toBe(false);
    expect(shouldDispatchMl(ago(240), ago(20), now, true)).toBe(false);
    expect(shouldDispatchMl(ago(240), ago(180), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(240), null, now, false)).toBe(false);
    // 2-hour cadence (GitHub Actions budget, 2026-11-10): 131 min old with a 121-min-old
    // dispatch -> dispatch; 130 min old -> wait; an hour-old forecast never dispatches.
    expect(shouldDispatchMl(ago(131), ago(121), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(130), null, now, true)).toBe(false);
    expect(shouldDispatchMl(ago(60), null, now, true)).toBe(false);
  });
  it("can never dispatch more than 12 predict runs a day", () => {
    expect(Math.floor(86_400_000 / ML_DISPATCH_COOLDOWN_MS)).toBeLessThanOrEqual(12);
  });
});
