import { describe, expect, it } from "vitest";
import { shadowVoidReason, voidAudit, voidReasonKey } from "./void-audit";

describe("void audit", () => {
  const m = { scheduled_at: "2026-11-09T18:00:00.000Z", status: "finished" };
  it("records the kickoff and status seen at void time", () => {
    expect(voidAudit("kickoff_changed", m, Date.parse("2026-11-09T21:00:00Z"))).toEqual({
      reason: "kickoff_changed", seen_scheduled_at: m.scheduled_at, seen_status: "finished", seen_at: "2026-11-09T21:00:00.000Z" });
    expect(voidAudit("cancelled", {}).seen_scheduled_at).toBeNull();
  });
  it("extends the shadow settle_reason and keeps the grouping key", () => {
    const s = shadowVoidReason("kickoff_changed", m);
    expect(s).toBe("kickoff_changed|seen_scheduled_at=2026-11-09T18:00:00.000Z|seen_status=finished");
    expect(voidReasonKey(s)).toBe("kickoff_changed");
    expect(voidReasonKey("recorded_after_kickoff")).toBe("recorded_after_kickoff");
    expect(voidReasonKey(null)).toBe("sem motivo");
  });
});
