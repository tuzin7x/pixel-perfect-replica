import { describe, expect, it } from "vitest";
import {
  evaluateTerminalSignals,
  type TerminalEvaluationFixture,
} from "./terminal-signal-evaluation";
import type { InitialSignal } from "@/features/terminal/lib/terminal-initial-signal";

const at = (hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 10, 22, hour, minute)).toISOString();
const asOf = Date.parse(at(16));
const condition = (index: number) => `0x${index.toString(16).padStart(64, "0")}`;
const signal = (index = 1, patch: Partial<InitialSignal> = {}): InitialSignal => ({
  condition_id: condition(index),
  match_id: `match-${index}`,
  market_id: String(index),
  scheduled_at: at(12),
  market_start_at: at(12, 5),
  format: "BO3",
  team1_id: "A",
  team2_id: "B",
  selected_team_id: "A",
  outcome: "Equipe A",
  book_price: 0.7,
  score: 100,
  rule_version: "initial-price-v1",
  observed_at: at(10, 29),
  recorded_at: at(10, 30),
  fetched_at: at(10, 28),
  opening_tick_id: 1,
  quote_tick_id: 2,
  opening_team1_mid: 0.36,
  opening_team2_mid: 0.54,
  quote_team1_mid: 0.66,
  quote_team2_mid: 0.44,
  source_id: "polymarket",
  source_url: "https://polymarket.com/event/cs2-alpha-beta",
  ...patch,
});
const fixture = (
  index = 1,
  patch: Partial<TerminalEvaluationFixture> = {},
): TerminalEvaluationFixture => ({
  id: `match-${index}`,
  status: "finished",
  scheduled_at: at(12),
  updated_at: at(15),
  format: "BO3",
  team1_id: "A",
  team2_id: "B",
  team1_score: 2,
  team2_score: 1,
  winner_team_id: "A",
  ...patch,
});

describe("prospective Terminal signal evaluation", () => {
  it("uses the selected side's normalized midpoints, with paired opening and decision scores", () => {
    const result = evaluateTerminalSignals([signal()], [fixture()], asOf);
    expect(result).toMatchObject({
      recorded: 1,
      duplicates: 0,
      pending: 0,
      excluded: 0,
      evaluated: 1,
      hits: 1,
      hitRate: 1,
      paper: null,
    });
    expect(result.signalBrier).toBeCloseTo(0.16, 14);
    expect(result.openingBrier).toBeCloseTo(0.36, 14);
    expect(result.signalLogLoss).toBeCloseTo(-Math.log(0.6), 14);
    expect(result.openingLogLoss).toBeCloseTo(-Math.log(0.4), 14);
    expect(result.hitRateCi?.lo).toBeCloseTo(0.2065432915, 9);
    expect(result.hitRateCi?.hi).toBe(1);
    expect(result.calibration.reduce((n, bin) => n + bin.n, 0)).toBe(1);
  });

  it("allows a selected underdog and uses its frozen side independently of current slot order", () => {
    const original = signal(1, {
      selected_team_id: "B",
      outcome: "Equipe B",
      book_price: 0.5,
      opening_team1_mid: 0.7,
      opening_team2_mid: 0.3,
      quote_team1_mid: 0.6,
      quote_team2_mid: 0.4,
    });
    const result = evaluateTerminalSignals(
      [original],
      [
        fixture(1, {
          team1_id: "B",
          team2_id: "A",
          team1_score: 2,
          team2_score: 1,
          winner_team_id: "B",
        }),
      ],
      asOf,
    );
    expect(result).toMatchObject({ evaluated: 1, hits: 1, hitRate: 1 });
    expect(result.signalBrier).toBeCloseTo(0.36, 14);
    expect(result.openingBrier).toBeCloseTo(0.49, 14);
    expect(result.calibration.find((bin) => bin.n)?.meanPrice).toBeCloseTo(0.4, 14);
  });

  it("deduplicates by earliest available recording before filtering quality or outcome", () => {
    const first = signal(1, { book_price: 0 });
    const later = signal(1, { condition_id: condition(2), recorded_at: at(11) });
    const result = evaluateTerminalSignals([later, first], [fixture()], asOf);
    expect(result).toMatchObject({
      recorded: 2,
      duplicates: 1,
      excluded: 1,
      evaluated: 0,
      hitRate: null,
    });
  });

  it("breaks recording-time ties by condition ID rather than input order or which side won", () => {
    const first = signal(1, { condition_id: condition(1) });
    const second = signal(1, {
      condition_id: condition(2),
      selected_team_id: "B",
      book_price: 0.5,
    });
    const result = evaluateTerminalSignals([second, first], [fixture()], asOf);
    expect(result).toMatchObject({ duplicates: 1, evaluated: 1, hits: 1 });
    expect(evaluateTerminalSignals([first, second], [fixture()], asOf)).toEqual(result);
  });

  it("does not let a future or undated recording choose the first available observation", () => {
    const future = signal(1, { condition_id: condition(0), recorded_at: at(17) });
    const undated = signal(1, { condition_id: condition(3), recorded_at: "" });
    expect(evaluateTerminalSignals([future, undated, signal()], [fixture()], asOf)).toMatchObject({
      recorded: 3,
      excluded: 2,
      duplicates: 0,
      evaluated: 1,
      hits: 1,
    });
  });

  it("reconciles all counts without counting duplicates as independent matches", () => {
    const rows = [
      signal(),
      signal(1, { condition_id: condition(9), recorded_at: at(11) }),
      signal(2),
      signal(3),
      signal(4, { recorded_at: at(17) }),
      signal(5, { recorded_at: "" }),
    ];
    const result = evaluateTerminalSignals(
      rows,
      [fixture(), fixture(3, { status: "cancelled" })],
      asOf,
    );
    expect(result).toMatchObject({
      recorded: 6,
      duplicates: 1,
      pending: 1,
      excluded: 3,
      evaluated: 1,
    });
    expect(result.recorded).toBe(
      result.duplicates + result.pending + result.excluded + result.evaluated,
    );
  });

  it.each<Partial<InitialSignal>>([
    { observed_at: at(10, 31) },
    { observed_at: "" },
    { fetched_at: "" },
    { fetched_at: at(10, 31) },
    { observed_at: at(11, 59), recorded_at: at(12) },
    { observed_at: at(11, 54), recorded_at: at(11, 55), market_start_at: at(11, 55) },
    { market_start_at: at(12, 16) },
    { selected_team_id: "C" },
    { team2_id: "A" },
    { condition_id: "not-canonical" },
  ])("excludes an unverifiable or non-prospective frozen signal: %j", (patch) => {
    expect(evaluateTerminalSignals([signal(1, patch)], [fixture()], asOf)).toMatchObject({
      excluded: 1,
      evaluated: 0,
    });
  });

  it("accepts observation equal to recording while still requiring recording strictly before both starts", () => {
    expect(
      evaluateTerminalSignals([signal(1, { observed_at: at(10, 30) })], [fixture()], asOf)
        .evaluated,
    ).toBe(1);
  });

  it.each([0, 1, -1, NaN, Infinity])(
    "excludes an invalid price %s from the entire paired sample",
    (bad) => {
      for (const patch of [
        { book_price: bad },
        { opening_team1_mid: bad },
        { quote_team2_mid: bad },
      ]) {
        const result = evaluateTerminalSignals([signal(1, patch)], [fixture()], asOf);
        expect(result).toMatchObject({
          excluded: 1,
          evaluated: 0,
          signalBrier: null,
          openingBrier: null,
          signalLogLoss: null,
          openingLogLoss: null,
        });
      }
    },
  );

  it("keeps empty and incomplete outcomes unavailable rather than supplying default metrics", () => {
    const empty = evaluateTerminalSignals([], [], asOf);
    expect(empty).toMatchObject({
      recorded: 0,
      evaluated: 0,
      hitRate: null,
      hitRateCi: null,
      signalBrier: null,
      openingBrier: null,
      signalLogLoss: null,
      openingLogLoss: null,
      paper: null,
    });
    expect(empty.calibration).toHaveLength(10);
    expect(
      empty.calibration.every(
        (bin) => bin.n === 0 && bin.meanPrice === null && bin.hitRate === null,
      ),
    ).toBe(true);
    expect(evaluateTerminalSignals([signal()], [], asOf)).toMatchObject({
      pending: 1,
      evaluated: 0,
    });
  });

  it.each<Partial<TerminalEvaluationFixture>>([
    { status: "upcoming" },
    { status: "live" },
    { status: "postponed" },
    { winner_team_id: null },
    { team1_score: null },
    { team2_score: null },
    { team1_score: 1, team2_score: 1 },
    { team1_score: 3 },
    { team1_score: 2.5 },
    { scheduled_at: null },
    { team1_id: null },
    { team2_id: null },
    { format: null },
    { updated_at: "" },
  ])("keeps absent or incomplete verification pending: %j", (patch) => {
    expect(evaluateTerminalSignals([signal()], [fixture(1, patch)], asOf)).toMatchObject({
      pending: 1,
      excluded: 0,
      evaluated: 0,
    });
  });

  it.each<Partial<TerminalEvaluationFixture>>([
    { status: "cancelled" },
    { scheduled_at: at(12, 1) },
    { format: "BO1" },
    { team1_id: "C" },
    { winner_team_id: "B" },
    { winner_team_id: "C" },
    { updated_at: at(11, 59) },
  ])("excludes a confirmed contradiction in the result snapshot: %j", (patch) => {
    expect(evaluateTerminalSignals([signal()], [fixture(1, patch)], asOf)).toMatchObject({
      excluded: 1,
      pending: 0,
      evaluated: 0,
    });
  });

  it("does not inspect future result metadata to decide hits or exclusions", () => {
    const result = evaluateTerminalSignals(
      [signal()],
      [fixture(1, { updated_at: at(17), team1_id: "different", winner_team_id: "different" })],
      asOf,
    );
    expect(result).toMatchObject({ pending: 1, excluded: 0, evaluated: 0, hits: 0, hitRate: null });
    expect(
      evaluateTerminalSignals([signal()], [fixture(1, { updated_at: at(16) })], asOf).evaluated,
    ).toBe(1);
    expect(
      evaluateTerminalSignals([signal()], [fixture(1, { updated_at: at(12) })], asOf).evaluated,
    ).toBe(1);
  });

  it("compares kickoff instants rather than timestamp spellings", () => {
    expect(
      evaluateTerminalSignals(
        [signal()],
        [fixture(1, { scheduled_at: "2026-11-22T09:00:00-03:00" })],
        asOf,
      ).evaluated,
    ).toBe(1);
  });

  it("refuses ambiguous duplicate fixture snapshots instead of choosing an input order", () => {
    const result = evaluateTerminalSignals(
      [signal()],
      [fixture(), fixture(1, { winner_team_id: "B" })],
      asOf,
    );
    expect(result).toMatchObject({ pending: 1, evaluated: 0 });
  });

  it.each([NaN, Infinity, -Infinity])("fails closed with an invalid asOf %s", (invalid) => {
    expect(evaluateTerminalSignals([signal()], [fixture()], invalid)).toMatchObject({
      recorded: 1,
      excluded: 1,
      evaluated: 0,
      paper: null,
    });
  });

  it("places probabilities on fixed half-open bins and keeps measured misses equal to zero", () => {
    const result = evaluateTerminalSignals(
      [
        signal(1, {
          opening_team1_mid: 0.2,
          opening_team2_mid: 0.8,
          quote_team1_mid: 0.3,
          quote_team2_mid: 0.7,
        }),
      ],
      [fixture(1, { team1_score: 1, team2_score: 2, winner_team_id: "B" })],
      asOf,
    );
    const bin = result.calibration.find((entry) => entry.n);
    expect(bin).toMatchObject({ lo: 0.3, hi: 0.4, n: 1, meanPrice: 0.3, hitRate: 0 });
    expect(result).toMatchObject({ hits: 0, hitRate: 0 });
    expect(result.signalLogLoss).toBeCloseTo(-Math.log(0.7), 14);
  });
});

describe("gross simulated one-dollar signal cohort", () => {
  const cohort = (n: number) => ({
    signals: Array.from({ length: n }, (_, i) =>
      signal(i + 1, {
        book_price: 0.5,
        opening_team1_mid: 0.3,
        opening_team2_mid: 0.7,
        quote_team1_mid: 0.4,
        quote_team2_mid: 0.6,
      }),
    ),
    fixtures: Array.from({ length: n }, (_, i) =>
      fixture(i + 1, {
        updated_at: at(i < 50 ? 14 : 15),
        ...(i < 90 ? {} : { team1_score: 1, team2_score: 2, winner_team_id: "B" }),
      }),
    ),
  });
  it("withholds paper ROI below 150 actual evaluated matches", () => {
    const sample = cohort(149);
    expect(evaluateTerminalSignals(sample.signals, sample.fixtures, asOf).paper).toBeNull();
    expect(
      evaluateTerminalSignals([...sample.signals, sample.signals[0]!], sample.fixtures, asOf),
    ).toMatchObject({ duplicates: 1, evaluated: 149, paper: null });
    const full = cohort(150);
    full.fixtures[149] = { ...full.fixtures[149]!, updated_at: at(17) };
    expect(evaluateTerminalSignals(full.signals, full.fixtures, asOf)).toMatchObject({
      pending: 1,
      evaluated: 149,
      paper: null,
    });
  });
  it("uses $1 cost and the recorded ask, grouping the curve only when results became available", () => {
    const sample = cohort(150);
    const result = evaluateTerminalSignals(sample.signals, sample.fixtures, asOf);
    expect(result.paper).toEqual({
      n: 150,
      stakeUsd: 150,
      pnlUsd: 30,
      roi: 0.2,
      curve: [
        { at: at(14), pnlUsd: 50 },
        { at: at(15), pnlUsd: 30 },
      ],
    });
    expect(result).toMatchObject({ evaluated: 150, hits: 90, hitRate: 0.6 });
    const expensive = sample.signals.map((row) => ({ ...row, book_price: 0.75 }));
    expect(evaluateTerminalSignals(expensive, sample.fixtures, asOf).paper?.pnlUsd).toBeCloseTo(
      -30,
      12,
    );
  });
  it("does not mutate source order and returns the same cohort when input order is reversed", () => {
    const sample = cohort(150);
    const rows = Object.freeze(sample.signals.map((row) => Object.freeze(row)));
    const fixtures = Object.freeze(sample.fixtures.map((row) => Object.freeze(row)));
    const original = evaluateTerminalSignals(rows, fixtures, asOf);
    expect(evaluateTerminalSignals([...rows].reverse(), [...fixtures].reverse(), asOf)).toEqual(
      original,
    );
    expect(rows[0]?.match_id).toBe("match-1");
  });
});
