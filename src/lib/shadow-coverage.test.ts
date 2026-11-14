import { describe, expect, it } from "vitest";
import { summarizeShadowCoverage, type ShadowCoverageFixture, type ShadowCoverageRow } from "./shadow-coverage";
const NOW = Date.UTC(2026, 10, 3, 12);
const ELO = "elo-series-v1/k24", V5 = "v5-shadow/hl30";
const fixture = (id: string, minFromNow: number, extra: Partial<ShadowCoverageFixture> = {}): ShadowCoverageFixture => ({
  id, status: "upcoming", scheduled_at: new Date(NOW + minFromNow * 60_000).toISOString(),
  team1_id: "a", team2_id: "b", format: "BO3", ...extra,
});
const row = (f: ShadowCoverageFixture, model_version: string, extra: Partial<ShadowCoverageRow> = {}): ShadowCoverageRow => ({
  match_id: f.id, model_version, scheduled_at: f.scheduled_at!, team1_id: f.team1_id!,
  team2_id: f.team2_id!, format: f.format!, outcome: "pending", ...extra,
});

describe("upcoming V5 vs Elo coverage", () => {
  it("counts unique games, complete pairs, partial and missing with urgent missing", () => {
    const fs = [fixture("paired", 120), fixture("partial", 20), fixture("missing", 14),
      fixture("invalid", 30, { team2_id: "a" }), fixture("started", -10),
      fixture("tooSoon", 1), fixture("tooLate", 24 * 60 + 2),
      fixture("live", 40, { status: "live" }), fixture("wrongFormat", 50, { format: null })];
    const rows = [
      row(fs[0]!, ELO), row(fs[0]!, V5),
      row(fs[0]!, V5), // duplicate records cannot inflate coverage
      row(fs[1]!, ELO),
      row(fs[2]!, "obsolete-model"),
      row(fixture("not-a-fixture", 40), V5),
    ];
    expect(summarizeShadowCoverage(fs, rows, NOW, ELO, V5)).toEqual({
      eligible: 3, paired: 1, partial: 1, missing: 1, missingWithin30Min: 2, truncated: false,
    });
  });
  it("empty schedule does not imply 100% prediction rate", () => {
    expect(summarizeShadowCoverage([], [], NOW, ELO, V5)).toMatchObject({
      eligible: 0, paired: 0, missing: 0, missingWithin30Min: 0,
    });
  });
  it("reports truncated windows so an incomplete query never looks exhaustive", () => {
    const f = fixture("f1", 150);
    expect(summarizeShadowCoverage([f], [row(f, ELO), row(f, V5)], NOW, ELO, V5, true)).toMatchObject({
      eligible: 1, paired: 1, truncated: true,
    });
  });
  it("ignores old model versions and predictions registered for different fixtures", () => {
    const f1 = fixture("f1", 11), f2 = fixture("f2", 150);
    expect(summarizeShadowCoverage([f1, f2], [
      row(f1, ELO), row(f1, "v5-old"), row(f2, V5),
    ], NOW, ELO, V5)).toMatchObject({
      eligible: 2, paired: 0, partial: 2, missing: 0, missingWithin30Min: 1,
    });
  });
  it("does not count stale roster, old kickoff, or voided forecasts after rescheduling", () => {
    const f = fixture("changed", 14);
    const oldKickoff = new Date(NOW + 180 * 60_000).toISOString();
    expect(summarizeShadowCoverage([f], [
      row(f, ELO, { scheduled_at: oldKickoff }),
      row(f, V5, { outcome: "void" }),
    ], NOW, ELO, V5)).toMatchObject({
      paired: 0, missing: 1, missingWithin30Min: 1,
    });
    expect(summarizeShadowCoverage([f], [
      row(f, ELO), row(f, V5, { team2_id: "replacement" }),
    ], NOW, ELO, V5)).toMatchObject({ paired: 0, partial: 1 });
    // A DB timestamptz can use a different offset/precision than the fixture.
    expect(summarizeShadowCoverage([f], [
      row(f, ELO, { scheduled_at: f.scheduled_at!.replace(".000Z", "+00:00") }),
      row(f, V5),
    ], NOW, ELO, V5)).toMatchObject({ paired: 1 });
  });
});

describe("confirmed reschedules count as coverage gaps (review of audit Z0)", () => {
  it("a postponed fixture rechecked within 30 min is eligible (the tier-S gap alarms); a stale or timeless one is not", () => {
    const fresh = new Date(NOW - 5 * 60_000).toISOString(), stale = new Date(NOW - 45 * 60_000).toISOString();
    const fs = [fixture("blast", 20, { status: "postponed", fetched_at: fresh }),
      fixture("stale", 40, { status: "postponed", fetched_at: stale }),
      fixture("noTime", 40, { status: "postponed", fetched_at: fresh, scheduled_at: null })];
    expect(summarizeShadowCoverage(fs, [], NOW, ELO, V5)).toEqual({
      eligible: 1, paired: 0, partial: 0, missing: 1, missingWithin30Min: 1, truncated: false,
    });
  });
});

describe("rows of a slipped or swapped fixture are coverage, as for the settlement (R16, review 2026-11-14)", () => {
  const created = new Date(NOW - 24 * 3_600_000).toISOString();
  it("a same-day slip recorded before both starts counts; another day or an unknown record time does not", () => {
    const f = fixture("slip", 20, { status: "postponed", fetched_at: new Date(NOW - 60_000).toISOString() });
    const old = new Date(NOW - 10 * 60_000).toISOString(); // planned 11:50, now 12:00, new start 12:20
    expect(summarizeShadowCoverage([f], [row(f, ELO, { scheduled_at: old, created_at: created }), row(f, V5, { scheduled_at: old, created_at: created })],
      NOW, ELO, V5)).toMatchObject({ eligible: 1, paired: 1, missing: 0, missingWithin30Min: 0 });
    const g = fixture("nextDay", 20 * 60);
    const far = new Date(NOW + 20 * 60 * 60_000 - 7 * 3_600_000).toISOString(); // moved 7 h
    expect(summarizeShadowCoverage([g], [row(g, ELO, { scheduled_at: far, created_at: created }), row(g, V5, { scheduled_at: far, created_at: created })],
      NOW, ELO, V5)).toMatchObject({ paired: 0, missing: 1 });
    expect(summarizeShadowCoverage([f], [row(f, ELO, { scheduled_at: old }), row(f, V5, { scheduled_at: old })],
      NOW, ELO, V5)).toMatchObject({ paired: 0, missing: 1, missingWithin30Min: 1 });
  });
  it("the same two teams in swapped slots still count; a replaced team never", () => {
    const f = fixture("swap", 90);
    expect(summarizeShadowCoverage([f], [row(f, ELO, { team1_id: "b", team2_id: "a" }), row(f, V5, { team1_id: "b", team2_id: "a" })],
      NOW, ELO, V5)).toMatchObject({ paired: 1 });
    expect(summarizeShadowCoverage([f], [row(f, ELO, { team1_id: "b", team2_id: "c" }), row(f, V5)],
      NOW, ELO, V5)).toMatchObject({ paired: 0, partial: 1 });
  });
});
