import { describe, expect, it } from "vitest";
import { deferAbstention } from "./pregame-opinions.server";

const now = Date.parse("2026-11-05T23:00:00Z");
const at = (h: number) => new Date(now + h * 3600_000).toISOString();

describe("deferAbstention", () => {
  it("waits to freeze an abstention until T-3h so a later ML pick can still be recorded", () => {
    expect(deferAbstention(null, at(20), now)).toBe(true);
    expect(deferAbstention(null, at(3.5), now)).toBe(true);
    // From T-3h it is frozen, so a fixture the provider starts early still has its record.
    expect(deferAbstention(null, at(2.5), now)).toBe(false);
    expect(deferAbstention(null, at(0.5), now)).toBe(false);
  });
  it("never delays a real pick", () => {
    expect(deferAbstention("team-a", at(20), now)).toBe(false);
  });
});
