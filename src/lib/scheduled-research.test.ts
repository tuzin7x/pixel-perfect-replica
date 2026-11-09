import { describe, expect, it } from "vitest";
import { shouldDispatchMl } from "./scheduled-research.server";

const now = Date.parse("2026-11-06T12:00:00Z");
const ago = (m: number) => new Date(now - m * 60_000).toISOString();
describe("ML backup dispatch", () => {
  it("dispatches only when predictions are stale, the cooldown passed and a token exists", () => {
    expect(shouldDispatchMl(ago(120), null, now, true)).toBe(true);
    expect(shouldDispatchMl(ago(30), null, now, true)).toBe(false);
    expect(shouldDispatchMl(ago(120), ago(20), now, true)).toBe(false);
    expect(shouldDispatchMl(ago(120), ago(90), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(120), null, now, false)).toBe(false);
    // Hourly cadence: 56 min old with a 51-min-old dispatch -> dispatch; 50 min old -> wait.
    expect(shouldDispatchMl(ago(56), ago(51), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(50), null, now, true)).toBe(false);
  });
});
