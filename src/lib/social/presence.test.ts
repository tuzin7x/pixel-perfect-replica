import { describe, expect, it } from "vitest";
import { isOnline, lastSeenLabel } from "./presence";

const now = Date.parse("2026-11-05T23:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("presence", () => {
  it("is online only within the 3-minute window", () => {
    expect(isOnline(ago(60_000), now)).toBe(true);
    expect(isOnline(ago(4 * 60_000), now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
  });
  it("labels last seen in pt-BR", () => {
    expect(lastSeenLabel(ago(10_000), now)).toBe("agora");
    expect(lastSeenLabel(ago(5 * 60_000), now)).toBe("há 5 min");
    expect(lastSeenLabel(ago(3 * 3600_000), now)).toBe("há 3 h");
    expect(lastSeenLabel(ago(26 * 3600_000), now)).toBe("há 1 dia");
    expect(lastSeenLabel(null, now)).toBeNull();
  });
});
