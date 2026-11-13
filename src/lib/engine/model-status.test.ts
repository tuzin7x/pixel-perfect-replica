import { describe, expect, it } from "vitest";
import { modelStatus } from "./prediction-jobs.server";
import { pregameMarketFixture } from "@/lib/schedule-board";

const now = Date.parse("2026-11-13T12:00:00Z");
describe("audit A8: Elo publication follows the confirmed-reschedule rule of the Painel", () => {
  const confirmed = { status: "postponed", scheduled_at: "2026-11-13T18:00:00Z", fetched_at: "2026-11-13T11:58:00Z" };
  it("a confirmed reschedule (new time, recent recheck) is forecastable, like on the Painel", () => {
    expect(pregameMarketFixture(confirmed as any, now)).toBe(true);
    expect(modelStatus(confirmed, now)).toBe("upcoming");
  });
  it("an unconfirmed postponement stays out (no time, or stale recheck)", () => {
    expect(modelStatus({ ...confirmed, scheduled_at: null }, now)).toBe("postponed");
    expect(modelStatus({ ...confirmed, fetched_at: "2026-11-12T10:00:00Z" }, now)).toBe("postponed");
  });
  it("other statuses are untouched", () => {
    for (const s of ["upcoming", "live", "finished", "cancelled"]) expect(modelStatus({ ...confirmed, status: s }, now)).toBe(s);
  });
});
