import { describe, expect, it } from "vitest";
import { calibrationReport } from "./calibration";

describe("calibration report", () => {
  it("is insufficient without enough rows", () => {
    expect(calibrationReport([{ p: 0.6, won: true }]).alert).toBe("insufficient");
  });
  it("flags overconfidence when the hit rate is far below the stated probability", () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ p: 0.75, won: i < 50, at: String(i).padStart(3, "0") }));
    const r = calibrationReport(rows);
    expect(r.alert).toBe("overconfident");
    expect(r.bands.find((b) => b.lo === 0.7)!.n).toBe(100);
    expect(r.hit).toBeCloseTo(0.5);
  });
  it("is calibrated when hits match probabilities", () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ p: 0.6, won: i % 10 < 6, at: String(i).padStart(3, "0") }));
    expect(calibrationReport(rows).alert).toBe("ok");
  });
});

describe("policyRank", () => {
  it("reads the frozen rule-set version, null for older records", async () => {
    const { policyRank } = await import("./calibration");
    expect(policyRank({ policyVersion: "p5-2026-11-09" })).toBe(5);
    expect(policyRank({ policyVersion: "p12-2026-12-01" })).toBe(12);
    expect(policyRank({ policyVersion: "p3" })).toBe(3);
    expect(policyRank({})).toBeNull();
    expect(policyRank(null)).toBeNull();
    expect(policyRank({ policyVersion: "x5" })).toBeNull();
  });
});
