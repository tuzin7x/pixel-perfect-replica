import { describe, expect, it } from "vitest";
import { deferForEnsemble } from "./pregame-opinions.server";

describe("deferForEnsemble", () => {
  const now = Date.parse("2026-11-06T12:00:00Z");
  it("p12 (owner, 2026-11-15): one model, no agreement gate, so an Elo pick never waits for the ensemble", () => {
    expect(deferForEnsemble("model", null, "2026-11-06T18:00:00Z", now)).toBe(false);
    expect(deferForEnsemble("model", 0.6, "2026-11-06T18:00:00Z", now)).toBe(false);
    expect(deferForEnsemble("model", null, "2026-11-06T12:30:00Z", now)).toBe(false);
    expect(deferForEnsemble(null, null, "2026-11-06T18:00:00Z", now)).toBe(false);
  });
});
