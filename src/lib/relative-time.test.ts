import { describe, expect, it } from "vitest";
import { relativeTime } from "./relative-time";
describe("relativeTime", () => {
  it("speaks in minutes, hours and days", () => {
    const now = 1_000_000_000_000;
    expect(relativeTime(now - 20_000, now)).toBe("agora");
    expect(relativeTime(now - 3 * 60_000, now)).toBe("há 3 min");
    expect(relativeTime(now - 2 * 3_600_000, now)).toBe("há 2 h");
    expect(relativeTime(now - 3 * 86_400_000, now)).toBe("há 3 d");
  });
});
