import { describe, expect, it } from "vitest";
import { countdownLabel } from "./kickoff-countdown";
import { formatCountdown } from "@/lib/schedule-board";

describe("countdownLabel", () => {
  it("shows days and hours from 24h on, so it never overflows the time column", () => {
    expect(countdownLabel(101 * 3600_000 + 9 * 60_000)).toBe("4d 05h");
    expect(countdownLabel(24 * 3600_000)).toBe("1d 00h");
  });
  it("keeps the shared HH:MM:SS below 24h", () => {
    const ms = 23 * 3600_000 + 59 * 60_000 + 59_000;
    expect(countdownLabel(ms)).toBe(formatCountdown(ms));
  });
});
