import { describe, expect, it } from "vitest";
import {
  ODDSPAPI_MAX_TRIES, linkOddspapiFixtures, oddspapiBudgetToday, oddspapiClosing, oddspapiHistoryQueue,
  parseOddspapiFixtures, parseOddspapiHistory, type OddspapiFixture,
} from "./oddspapi";

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const fx = (id: string, p1: string, p2: string, start: string, trueStart: string | null = null): OddspapiFixture =>
  ({ fixtureId: id, participant1Name: p1, participant2Name: p2, startTime: start, trueStartTime: trueStart, tournamentId: 1 });
const T = Date.parse("2026-11-10T12:00:00Z");

describe("oddspapiBudgetToday (250 a month, reserve 30, at most 8 a day)", () => {
  it("spreads what is left over the days until the month ends", () => {
    expect(oddspapiBudgetToday(0, 0, T)).toBe(8); // 220 / 21 days = 10 -> cap 8
    expect(oddspapiBudgetToday(160, 0, T)).toBe(2); // 60 / 21 days
    expect(oddspapiBudgetToday(160, 2, T)).toBe(0); // today's share already used
    expect(oddspapiBudgetToday(3, 3, T)).toBe(5);
  });
  it("never goes into the reserve and never negative", () => {
    expect(oddspapiBudgetToday(220, 0, T)).toBe(0);
    expect(oddspapiBudgetToday(400, 0, T)).toBe(0);
    expect(oddspapiBudgetToday(219, 0, Date.parse("2026-11-30T23:00:00Z"))).toBe(1);
  });
});

describe("parseOddspapiFixtures", () => {
  it("keeps id, names and starts; drops broken rows", () => {
    const rows = parseOddspapiFixtures([
      { fixtureId: "id1704460976485146", participant1Name: " Natus Vincere Junior ", participant2Name: "Sanctum", startTime: "2026-11-10T14:10:00.000Z",
        trueStartTime: "2026-11-10T14:06:45.089Z", tournamentId: 44609, hasOdds: true },
      { fixtureId: "bad id!", participant1Name: "A", participant2Name: "B", startTime: "2026-11-10T14:10:00.000Z" },
      { fixtureId: "id1704460976485147", participant1Name: "A", participant2Name: "", startTime: "2026-11-10T14:10:00.000Z" },
      { fixtureId: "id1704460976485148", participant1Name: "A", participant2Name: "B", startTime: "soon" },
    ]);
    expect(rows).toEqual([{ fixtureId: "id1704460976485146", participant1Name: "Natus Vincere Junior", participant2Name: "Sanctum",
      startTime: "2026-11-10T14:10:00.000Z", trueStartTime: "2026-11-10T14:06:45.089Z", tournamentId: 44609 }]);
    expect(parseOddspapiFixtures({ error: "x" })).toEqual([]);
  });
});

describe("linkOddspapiFixtures (same two teams, start within 3 h, ambiguity never links)", () => {
  const ours = [{ id: "m1", team1Name: "FURIA", team2Name: "Legacy", scheduledAt: "2026-11-11T02:05:00Z" }];
  it("links the same pair in either order", () => {
    const a = linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy", "2026-11-11T02:00:00Z")], ours, key, key);
    expect(a.links).toEqual([{ matchId: "m1", fixture: expect.objectContaining({ fixtureId: "idAAAAAA" }), swapped: false }]);
    const b = linkOddspapiFixtures([fx("idAAAAAA", "Legacy", "Furia", "2026-11-11T02:00:00Z")], ours, key, key);
    expect(b.links[0]!.swapped).toBe(true);
  });
  it("accepts the provider's real start when the planned one is far", () => {
    const r = linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy", "2026-11-10T20:00:00Z", "2026-11-11T02:10:00Z")], ours, key, key);
    expect(r.links).toHaveLength(1);
  });
  it("does not link another day, another team, or two candidates", () => {
    expect(linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy", "2026-11-11T06:00:00Z")], ours, key, key)).toMatchObject({ links: [], unmatched: 1 });
    expect(linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy Academy", "2026-11-11T02:00:00Z")], ours, key, key)).toMatchObject({ links: [], unmatched: 1 });
    expect(linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy", "2026-11-11T02:00:00Z"), fx("idBBBBBB", "Legacy", "Furia", "2026-11-11T03:00:00Z")], ours, key, key))
      .toMatchObject({ links: [], ambiguous: 1 });
  });
  it("does not link one provider fixture to two of ours", () => {
    const two = [...ours, { id: "m2", team1Name: "Legacy", team2Name: "FURIA", scheduledAt: "2026-11-11T03:30:00Z" }];
    expect(linkOddspapiFixtures([fx("idAAAAAA", "Furia", "Legacy", "2026-11-11T02:00:00Z")], two, key, key)).toMatchObject({ links: [], ambiguous: 2 });
  });
});

// Shape of the real `/v4/historical-odds` answer (2026-11-10), trimmed.
const pt = (createdAt: string, price: number, active = true) => ({ createdAt, price, limit: null, active, exchangeMeta: null });
const history = {
  fixtureId: "id1704460976485146",
  bookmakers: {
    pinnacle: { markets: {
      "171": { outcomes: {
        "171": { players: { "0": [pt("2026-11-10T05:00:00.000Z", 1.5), pt("2026-11-10T09:00:00.000Z", 1.4), pt("2026-11-10T13:59:00.000Z", 1.4, false), pt("2026-11-10T14:30:00.000Z", 1.1)] } },
        "172": { players: { "0": [pt("2026-11-10T05:00:00.000Z", 2.6), pt("2026-11-10T10:00:00.000Z", 3.0), pt("2026-11-10T13:59:00.000Z", 3.0, false), pt("2026-11-10T14:30:00.000Z", 7)] } },
      } },
      "173": { outcomes: { "173": { players: { "0": [pt("2026-11-10T05:00:00.000Z", 1.9)] } } } },
    } },
    "bad book!": { markets: { "171": { outcomes: {} } } },
    bet365: { markets: { "1725": { outcomes: {} } } },
  },
};
const CUT = Date.parse("2026-11-10T14:06:45Z");

describe("parseOddspapiHistory (winner market, pre-kickoff, oriented to our fixture)", () => {
  it("emits one full quote per change, carrying the other side forward, and stops at the start", () => {
    const { points, dropped } = parseOddspapiHistory(history, false, CUT);
    expect(dropped).toBe(0);
    expect(points).toEqual([
      { bookmaker: "pinnacle", observedAt: "2026-11-10T05:00:00.000Z", team1Price: 1.5, team2Price: 2.6, active: true },
      { bookmaker: "pinnacle", observedAt: "2026-11-10T09:00:00.000Z", team1Price: 1.4, team2Price: 2.6, active: true },
      { bookmaker: "pinnacle", observedAt: "2026-11-10T10:00:00.000Z", team1Price: 1.4, team2Price: 3.0, active: true },
      { bookmaker: "pinnacle", observedAt: "2026-11-10T13:59:00.000Z", team1Price: 1.4, team2Price: 3.0, active: false },
    ]);
  });
  it("swaps the sides when the provider's participant 1 is our team 2", () => {
    const { points } = parseOddspapiHistory(history, true, CUT);
    expect(points[0]).toMatchObject({ team1Price: 2.6, team2Price: 1.5 });
  });
  it("keeps the opening and the latest points above the cap and says how many were dropped", () => {
    const { points, dropped } = parseOddspapiHistory(history, false, CUT, 2);
    expect(dropped).toBe(2);
    expect(points.map((p) => p.observedAt)).toEqual(["2026-11-10T05:00:00.000Z", "2026-11-10T13:59:00.000Z"]);
  });
  it("returns nothing for an error body", () => {
    expect(parseOddspapiHistory({ error: { message: "x" } }, false, CUT)).toEqual({ points: [], dropped: 0 });
    expect(parseOddspapiHistory(null, false, CUT)).toEqual({ points: [], dropped: 0 });
  });
});

describe("oddspapiClosing", () => {
  it("is the last ACTIVE two-sided point, with the margin removed", () => {
    const { points } = parseOddspapiHistory(history, false, CUT);
    const c = oddspapiClosing(points, "pinnacle")!;
    expect(c).toMatchObject({ observedAt: "2026-11-10T10:00:00.000Z", team1Price: 1.4, team2Price: 3.0 });
    expect(c.fair1).toBeCloseTo((1 / 1.4) / (1 / 1.4 + 1 / 3), 9);
    expect(oddspapiClosing(points, "bet365")).toBeNull();
  });
});

describe("oddspapiHistoryQueue", () => {
  const item = (ref: string, o: Partial<Parameters<typeof oddspapiHistoryQueue>[0][number]> = {}) =>
    ({ matchId: ref, fixtureRef: ref, finished: true, hasPick: false, startedAt: 1, tries: 0, done: false, ...o });
  it("asks only finished fixtures not done and under the try limit, picks first, newest first", () => {
    const q = oddspapiHistoryQueue([item("a", { startedAt: 5 }), item("b", { hasPick: true, startedAt: 1 }), item("c", { finished: false, hasPick: true }),
      item("d", { done: true, hasPick: true }), item("e", { tries: ODDSPAPI_MAX_TRIES, hasPick: true }), item("f", { startedAt: 9 })], 2);
    expect(q.map((i) => i.fixtureRef)).toEqual(["b", "f"]);
    expect(oddspapiHistoryQueue([item("a")], 0)).toEqual([]);
  });
});
