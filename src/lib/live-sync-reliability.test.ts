import { describe, expect, it, vi } from "vitest";
import { liveRowDiff, sameInstant } from "./providers/live-diff";
import { workerContextFrom } from "./worker-context";
import { normalizePandascoreMatches } from "./providers/pandascore";
import { boardBucket } from "./schedule-board";

describe("live refresh only rewrites rows that really changed", () => {
  const row = { status: "finished", scheduled_at: "2026-11-03T02:04:18+00:00", team1_score: 0, team2_score: 2 };
  it("DB '+00:00' and provider 'Z' for the same instant are equal", () => {
    expect(sameInstant("2026-11-03T02:04:18+00:00", "2026-11-03T02:04:18.000Z")).toBe(true);
    expect(liveRowDiff(row, { status: "finished", scheduledAt: "2026-11-03T02:04:18Z", team1Score: 0, team2Score: 2 }))
      .toEqual({ stateChanged: false, scheduleChanged: false, scoreChanged: false });
  });
  it("a real kickoff move, status change or score change is detected", () => {
    const d = liveRowDiff({ ...row, status: "live", team2_score: 1 },
      { status: "finished", scheduledAt: "2026-11-03T02:10:00Z", team1Score: 0, team2Score: 2 });
    expect(d).toEqual({ stateChanged: true, scheduleChanged: true, scoreChanged: true });
  });
  it("a time removed by the provider (unannounced delay) counts as a change", () => {
    expect(sameInstant("2026-11-03T02:00:00+00:00", null)).toBe(false);
  });
});

describe("scheduled job keeps running after replying to the scheduler", () => {
  it("uses the explicit ctx when present", () => {
    const waitUntil = vi.fn();
    workerContextFrom({ waitUntil }, {})!.waitUntil(Promise.resolve());
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
  it("falls back to the Cloudflare context Nitro attaches to the request", () => {
    const waitUntil = vi.fn();
    const req = { runtime: { cloudflare: { context: { waitUntil } } } };
    workerContextFrom(undefined, req)!.waitUntil(Promise.resolve());
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
  it("falls back to request.waitUntil", () => {
    const req = { waitUntil: vi.fn() };
    workerContextFrom(undefined, req)!.waitUntil(Promise.resolve());
    expect(req.waitUntil).toHaveBeenCalledTimes(1);
  });
  it("local dev without any context runs inline", () => {
    expect(workerContextFrom(undefined, new Request("https://x.invalid"))).toBeUndefined();
  });
});

// Real PandaScore payload shapes seen on 2026-11-03 (IEM, Aurora x G2 / TYLOO x 9z).
const panda = (over: Record<string, unknown>) => ({
  id: 1781473, status: "finished", scheduled_at: "2026-11-03T02:00:00Z", begin_at: "2026-11-03T02:04:36Z",
  original_scheduled_at: "2026-11-04T04:30:00Z", rescheduled: true, number_of_games: 3, forfeit: false,
  opponents: [{ opponent: { id: 131505, name: "Aurora Gaming", slug: "aurora" } },
    { opponent: { id: 3210, name: "G2", slug: "g2" } }],
  results: [{ team_id: 131505, score: 2 }, { team_id: 3210, score: 1 }],
  tournament: { id: 1, name: "Playoffs" }, league: { id: 2, name: "IEM" }, serie: { id: 3, full_name: "IEM 2026" },
  ...over,
});
const at = "2026-11-03T05:56:00Z";
const now = Date.parse(at);

describe("terminal states from the official source", () => {
  it("finished 2-1 BO3 leaves every active board section", () => {
    const m = normalizePandascoreMatches([panda({})], at)[0]!;
    expect(m.status).toBe("finished");
    expect([m.team1Score, m.team2Score]).toEqual([2, 1]);
    expect(boardBucket({ status: m.status, scheduled_at: m.scheduledAt, live_updated_at: null,
      format: m.format, team1_score: m.team1Score, team2_score: m.team2Score }, now)).toBe("hidden");
  });
  it("cancelled never carries a score", () => {
    const m = normalizePandascoreMatches([panda({ status: "canceled", results: [] })], at)[0]!;
    expect(m.status).toBe("cancelled");
    expect(m.team1Score).toBeNull();
  });
  it("a running game with a partial payload (no results) stays live without a score", () => {
    const m = normalizePandascoreMatches([panda({ status: "running", results: undefined })], at)[0]!;
    expect(m.status).toBe("live");
    expect(m.team1Score).toBeNull();
  });
  it("a not-started game whose time passed is never treated as live or finished", () => {
    const m = normalizePandascoreMatches([panda({ status: "not_started", rescheduled: false,
      original_scheduled_at: "2026-11-03T02:00:00Z", begin_at: null, results: [] })], at)[0]!;
    expect(m.status).toBe("upcoming");
    expect(m.team1Score).toBeNull();
  });
  it("a forfeit with an incomplete series score is stored as given; the DB trigger then derives no winner", () => {
    const m = normalizePandascoreMatches([panda({ forfeit: true, results: [{ team_id: 131505, score: 1 }, { team_id: 3210, score: 0 }] })], at)[0]!;
    expect(m.status).toBe("finished");
    expect([m.team1Score, m.team2Score]).toEqual([1, 0]); // BO3 1-0 is not format-consistent → no winner
  });
});
