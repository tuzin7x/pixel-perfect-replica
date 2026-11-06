import { describe, expect, it } from "vitest";
import { deferForEnsemble } from "./pregame-opinions.server";

describe("deferForEnsemble", () => {
  const now = Date.parse("2026-11-06T12:00:00Z");
  it("waits for the ensemble before T-1h for Elo-based picks only", () => {
    expect(deferForEnsemble("model", null, "2026-11-06T18:00:00Z", now)).toBe(true);
    expect(deferForEnsemble("model", 0.6, "2026-11-06T18:00:00Z", now)).toBe(false);
    expect(deferForEnsemble("model", null, "2026-11-06T12:30:00Z", now)).toBe(false);
    expect(deferForEnsemble(null, null, "2026-11-06T18:00:00Z", now)).toBe(false);
  });
});
