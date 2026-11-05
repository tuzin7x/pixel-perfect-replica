import { describe, expect, it } from "vitest";
import { walkV4, V4_BASELINE, type V4Match } from "./ai-v4-lab";
import { v7RosterEvents, walkV7, selectV7Shrink, V7_SHADOW_PARAMS, type V7Evidence, type V7ArchiveEntry, type V7RosterEvent } from "./v7-lab";
import type { RosterObservation } from "./lineup-asof";

const H = 3600_000, DAY = 24 * H;
const at = (s: string) => Date.parse(s);
const iso = (t: number) => new Date(t).toISOString();
const OLD = at("2026-10-01T00:00:00Z"), EVENT = at("2026-11-03T00:00:00Z");
const oldFive = ["a", "b", "c", "d", "e"], newFive = ["a", "b", "c", "f", "g"];
const entry = (published_on: string, roster = oldFive, team_key = "aurora", position = 1): V7ArchiveEntry =>
  ({ published_on, roster, team_key, position });
const evidence = (extra: Partial<V7Evidence> = {}): V7Evidence => ({
  archive: [entry("2026-10-05"), entry("2026-11-02", newFive)],
  teams: [{ id: "A", name: "Aurora" }, { id: "B", name: "Other" }], observations: [], ...extra,
});
const match = (id: string, when: number, extra: Partial<V4Match> = {}): V4Match =>
  ({ id, at: when, a: "A", b: "B", sa: 2, sb: 0, format: "BO3", ...extra });
const observation = (when: string, playerIds: string[]): RosterObservation =>
  ({ teamId: "A", observedAt: when, playerIds, sourceUrl: "https://api.pandascore.co/teams/1" });
const november = (events: V7RosterEvent[]) => events.find(e => e.teamId === "A" && e.edition === "2026-11-02")!;

describe("V7 dated roster evidence", () => {
  it("compares exact five-player Valve editions, counts departures, and embargoes the entire publication day", () => {
    const events = v7RosterEvents(evidence());
    expect(november(events)).toMatchObject({ at: EVENT, changed: 2, source: "valve",
      previousEdition: "2026-10-05", edition: "2026-11-02" });
    const run = (when: number) => walkV7([match("old", OLD), match("up", when)], V7_SHADOW_PARAMS, events).at(-1)!;
    expect(run(EVENT - 1).shrinksA).toBe(0);
    expect(run(EVENT).shrinksA).toBe(1);
    expect(run(EVENT).p).toBeLessThan(run(EVENT - 1).p);
  });
  it("normalizes case/whitespace without treating them as replacements", () => {
    const events = v7RosterEvents(evidence({ archive: [entry("2026-10-05"), entry("2026-11-02", [" A ", "B", "C", "D", "E"])] }));
    expect(november(events).changed).toBe(0);
  });
  it.each([
    ["duplicate players", ["a", "a", "c", "f", "g"]],
    ["expanded bench", [...newFive, "h"]],
    ["partial roster", newFive.slice(0, 4)],
  ])("does not invent evidence from %s", (_label, roster) => {
    const events = v7RosterEvents(evidence({ archive: [entry("2026-10-05"), entry("2026-11-02", roster)] }));
    expect(november(events)).toMatchObject({ source: "missing", changed: null });
  });
  it("rejects ambiguous org entries and ambiguous local names", () => {
    const duplicate = v7RosterEvents(evidence({ archive: [entry("2026-10-05"), entry("2026-11-02", newFive), entry("2026-11-02", oldFive, "aurora", 2)] }));
    expect(november(duplicate).changed).toBeNull();
    const sameName = v7RosterEvents(evidence({ teams: [{ id: "A", name: "Aurora" }, { id: "X", name: "Aurora" }] }));
    expect(sameName.every(e => e.changed === null)).toBe(true);
  });
  it("does not skip a missing immediately preceding global edition", () => {
    const events = v7RosterEvents(evidence({ archive: [entry("2026-09-07"), entry("2026-10-05", oldFive, "other"), entry("2026-11-02", newFive)] }));
    expect(events.filter(e => e.teamId === "A").every(e => e.changed === null)).toBe(true);
  });
  it("does not bridge a confirmed edition missing ENTIRELY from the export", () => {
    const events = v7RosterEvents(evidence({ archive: [entry("2026-09-07"), entry("2026-11-02", newFive)] }));
    expect(november(events)).toMatchObject({ previousEdition: "2026-10-05", changed: null, source: "missing" });
  });
  it("uses two dated PandaScore UUID sets only as fallback, without mixing Valve nicknames", () => {
    const observations = [observation("2026-10-05T12:00:00Z", oldFive), observation("2026-11-02T12:00:00Z", newFive)];
    const events = v7RosterEvents(evidence({ archive: [entry("2026-10-05", []), entry("2026-11-02", [])], observations }));
    expect(november(events)).toMatchObject({ source: "pandascore", changed: 2, observedAt: observations.map(o => o.observedAt) });
    expect(november(events).sourceUrls).toHaveLength(2);
    // Available Valve comparison has precedence, even if Panda disagrees.
    expect(november(v7RosterEvents(evidence({ observations, archive: [entry("2026-10-05"), entry("2026-11-02")] }))).changed).toBe(0);
  });
  it("later observations never rewrite an earlier edition event or prediction", () => {
    const e = evidence({ archive: [entry("2026-10-05", []), entry("2026-11-02", [])],
      observations: [observation("2026-10-05T12:00:00Z", oldFive)] });
    const before = v7RosterEvents(e);
    const after = v7RosterEvents({ ...e, observations: [...e.observations, observation("2026-11-03T00:00:00.001Z", newFive)] });
    expect(after).toEqual(before);
    expect(walkV7([match("old", OLD), match("next", EVENT + H)], V7_SHADOW_PARAMS, after))
      .toEqual(walkV7([match("old", OLD), match("next", EVENT + H)], V7_SHADOW_PARAMS, before));
  });
  it("fails closed on stale, conflicting, expanded or future-only PandaScore rosters", () => {
    const base = observation("2026-10-05T12:00:00Z", oldFive);
    for (const observations of [
      [observation("2026-09-01T00:00:00Z", oldFive)],
      [base, observation("2026-11-02T11:00:00Z", oldFive), observation("2026-11-02T12:00:00Z", newFive)],
      [base, observation("2026-11-02T12:00:00Z", [...newFive, "bench"])],
      [observation("2026-11-04T00:00:00Z", newFive)],
    ]) expect(november(v7RosterEvents(evidence({ archive: [entry("2026-10-05", []), entry("2026-11-02", [])], observations }))).changed).toBeNull();
  });
});

describe("V7 production Elo walk", () => {
  const events = v7RosterEvents(evidence());
  const fixtures = Array.from({ length: 400 }, (_, i) => match(`m${i}`, OLD + i * 6 * H, {
    a: i % 2 ? "A" : "B", b: `other${i % 7}`, format: (["BO1", "BO3", "BO5"] as const)[i % 3]!,
    sa: i % 4 ? 2 : 0, sb: i % 4 ? 0 : 2,
  }));
  it("is exactly walkV4(V4_BASELINE) with shrink disabled or without evidence, across formats", () => {
    const expected = walkV4(fixtures, V4_BASELINE);
    for (const rows of [walkV7(fixtures, { shrink: 0 }, events), walkV7(fixtures, V7_SHADOW_PARAMS, [])])
      expect(rows.map(({ ratingA, ratingB, shrinksA, shrinksB, rosterA, rosterB, ...r }) => r)).toEqual(expected);
  });
  it("shrinks toward 1500 once per edition, never on every fixture", () => {
    const only = new Set(["up1", "up2"]);
    const rows = walkV7([match("old", OLD), match("up1", EVENT), match("up2", EVENT + DAY)], { shrink: 0.5 }, [...events, ...events], { forecastOnly: only });
    expect(rows[1]).toMatchObject({ ratingA: 1506, ratingB: 1488, shrinksA: 1 });
    expect(rows[2]!.ratingA).toBe(rows[1]!.ratingA);
    expect(rows[2]!.p).toBe(rows[1]!.p);
    expect(rows[2]!.shrinksA).toBe(1);
  });
  it("one change never triggers shrink and two changes can fully reset the rating to the prior", () => {
    const one = events.map(e => ({ ...e, changed: e.teamId === "A" ? 1 : null }));
    const input = [match("old", OLD), match("up", EVENT)];
    expect(walkV7(input, { shrink: 1 }, one).at(-1)!.ratingA).toBe(1512);
    expect(walkV7(input, { shrink: 1 }, events).at(-1)!.ratingA).toBe(1500);
  });
  it("does not use its own/future result, and obeys the exact 24h result boundary", () => {
    const input = [match("old", OLD), match("early", OLD + DAY - 1), match("boundary", OLD + DAY)];
    expect(walkV7(input, V7_SHADOW_PARAMS, [])[1]!.p).toBe(0.5);
    expect(walkV7(input, V7_SHADOW_PARAMS, [])[2]!.p).toBeGreaterThan(0.5);
    const altered = input.map((m, i) => i ? { ...m, sa: 0, sb: 2 } : m);
    expect(walkV7(altered, V7_SHADOW_PARAMS, []).map(r => r.p)).toEqual(walkV7(input, V7_SHADOW_PARAMS, []).map(r => r.p));
  });
  it("caps roster events and newly available results at recording time for tomorrow's target", () => {
    const input = [match("old", OLD), match("recent", EVENT - 12 * H), match("tomorrow", EVENT + 12 * H)];
    const opts = { asOf: EVENT - 1, forecastOnly: new Set(["tomorrow"]) };
    const row = walkV7(input, V7_SHADOW_PARAMS, events, opts).at(-1)!;
    expect(row).toMatchObject({ shrinksA: 0, nA: 1 });
    expect(walkV7(input.map(m => m.id === "recent" ? { ...m, sa: 0, sb: 2 } : m), V7_SHADOW_PARAMS, events, opts).at(-1)!.p).toBe(row.p);
  });
  it("processes results that clear embargo before shrinking at the same instant", () => {
    const rows = walkV7([match("old", EVENT - DAY), match("up", EVENT)], { shrink: 1 }, events);
    expect(rows[1]).toMatchObject({ ratingA: 1500, ratingB: 1488, shrinksA: 1, nA: 1 });
  });
  it("validation selection ignores arbitrary test outcomes, fixtures and roster changes", () => {
    const c60 = OLD + 240 * 6 * H, c80 = OLD + 320 * 6 * H;
    const expected = selectV7Shrink(fixtures, events, c60, c80);
    const poisoned = fixtures.map(m => m.at >= c80 ? { ...m, sa: 0, sb: 99 } : m);
    const future = events.map(e => ({ ...e, at: c80 + DAY, edition: "2099-01-01", changed: 5 }));
    expect(selectV7Shrink(poisoned, [...events, ...future], c60, c80)).toEqual(expected);
    expect(selectV7Shrink(fixtures.filter(m => m.at < c80), events, c60, c80)).toEqual(expected);
    expect(() => selectV7Shrink([], [], c60, c80)).toThrow("validação");
  });
});
