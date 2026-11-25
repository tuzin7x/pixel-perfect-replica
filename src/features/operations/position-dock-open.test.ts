import { describe, expect, it } from "vitest";
import { stillOpen } from "./position-dock";

describe("position box (owner 2026-11-25)", () => {
  it("a decided market (0-1¢ or 99¢+) leaves the box; a live one stays", () => {
    expect(stillOpen({ curPrice: 0 })).toBe(false);
    expect(stillOpen({ curPrice: 0.005 })).toBe(false);
    expect(stillOpen({ curPrice: 0.995 })).toBe(false);
    expect(stillOpen({ curPrice: 0.47 })).toBe(true);
  });
});
