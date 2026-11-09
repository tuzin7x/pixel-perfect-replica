import { describe, expect, it } from "vitest";
import { championEloSource } from "./champion-elo";

const kick = Date.parse("2026-11-10T18:00:00Z");
const now = Date.parse("2026-11-09T19:00:00Z");
const pred = { p1: 0.62, version: "elo-series-v1", recordedAt: "2026-11-06T10:00:00Z" };

describe("championEloSource (p6)", () => {
  it("uses the champion shadow row recorded before the pick", () => {
    const s = championEloSource(pred, { model_version: "elo-series-v1/k24", team1_prob: 0.571234, created_at: "2026-11-09T18:05:00Z" }, kick, now);
    expect(s).toEqual({ kind: "shadow_champion", version: "elo-series-v1/k24", p1: 0.571234, recordedAt: "2026-11-09T18:05:00Z" });
  });
  it("falls back to the newest registered prediction when the shadow row is missing", () => {
    expect(championEloSource(pred, null, kick, now)).toEqual({ kind: "prediction", ...pred });
  });
  it("ignores a shadow row recorded after now or at/after kickoff", () => {
    expect(championEloSource(pred, { model_version: "x", team1_prob: 0.4, created_at: "2026-11-09T19:00:01Z" }, kick, now)?.kind).toBe("prediction");
    expect(championEloSource(pred, { model_version: "x", team1_prob: 0.4, created_at: "2026-11-10T18:00:00Z" }, kick, kick + 1)?.kind).toBe("prediction");
  });
  it("ignores invalid shadow probabilities", () => {
    for (const p of [0, 1, Number.NaN, "abc", null])
      expect(championEloSource(pred, { model_version: "x", team1_prob: p, created_at: "2026-11-09T18:00:00Z" }, kick, now)?.kind).toBe("prediction");
  });
  it("never creates an Elo number without a registered prediction", () => {
    expect(championEloSource(null, { model_version: "x", team1_prob: 0.7, created_at: "2026-11-09T18:00:00Z" }, kick, now)).toBeNull();
  });
});
