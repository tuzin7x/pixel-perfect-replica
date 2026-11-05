import { describe, it, expect } from "vitest";
import { summarizeFaceitRecent } from "./faceit-form";
describe("summarizeFaceitRecent", () => {
  it("aggregates K/D from totals and averages ADR/HS", () => {
    const f = summarizeFaceitRecent({ items: [
      { stats: { Result: "1", Kills: "25", Deaths: "15", ADR: "95.5", "Headshots %": "50", "Match Finished At": 1793900000000 } },
      { stats: { Result: "0", Kills: "15", Deaths: "20", ADR: "70.5", "Headshots %": "40" } },
      { nope: true },
    ] });
    expect(f).toMatchObject({ matches: 2, winRate: 0.5, kd: 1.14, adr: 83, hs: 45 });
    expect(f!.lastMatchAt).toBe(new Date(1793900000000).toISOString());
  });
  it("returns null on malformed payloads", () => { expect(summarizeFaceitRecent({})).toBeNull(); });
});
