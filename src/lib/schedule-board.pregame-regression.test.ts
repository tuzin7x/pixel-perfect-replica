import { describe, expect, it } from "vitest";
import { pregamePickEligible, PREGAME_PICK_WINDOW_MS, type ScheduleRow } from "./schedule-board";

const NOW = Date.parse("2026-11-05T20:00:00Z");
const row = (status: string, kickoff: number | null): ScheduleRow => ({
  status,
  scheduled_at: kickoff === null ? null : new Date(kickoff).toISOString(),
  live_updated_at: null,
});

describe("pregame pick visibility across provider status transitions", () => {
  it("retains an existing pregame pick through upcoming, postponed and live", () => {
    for (const status of ["upcoming", "postponed", "live"]) {
      expect(pregamePickEligible(row(status, NOW - 30 * 60_000), NOW)).toBe(true);
    }
  });
  it("does not display pregame picks for completed or cancelled matches", () => {
    for (const status of ["finished", "cancelled"]) {
      expect(pregamePickEligible(row(status, NOW - 30 * 60_000), NOW)).toBe(false);
    }
  });
  it("rejects missing and invalid kickoff timestamps", () => {
    expect(pregamePickEligible(row("upcoming", null), NOW)).toBe(false);
    expect(pregamePickEligible({ ...row("upcoming", NOW), scheduled_at: "invalid" }, NOW)).toBe(false);
  });
  it("preserves the exact display window boundary", () => {
    expect(pregamePickEligible(row("live", NOW - PREGAME_PICK_WINDOW_MS), NOW)).toBe(true);
    expect(pregamePickEligible(row("live", NOW - PREGAME_PICK_WINDOW_MS - 1), NOW)).toBe(false);
  });
  it("keeps future scheduled picks eligible", () => {
    expect(pregamePickEligible(row("upcoming", NOW + 6 * 3600_000), NOW)).toBe(true);
  });
});
