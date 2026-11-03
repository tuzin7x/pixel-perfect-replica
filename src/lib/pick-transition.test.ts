import { describe, expect, it } from "vitest";
import { pregamePickEligible, boardBucket, PREGAME_PICK_WINDOW_MS } from "./schedule-board";
import { mergePickMemory } from "./pick-memory";
import { pickDisplay } from "./pick-display";
import { pickClasses } from "@/components/pick-card";
import { assessPregame } from "./engine/transparent-assessment";
import { historyBeforeKickoff } from "./engine/pregame-history";
import { getCatalogPrimaryPick } from "./polymarket/catalog-primary-pick";
import type { PregameInsight, HistoricResult } from "./engine/pregame";
import type { CatalogGameAnalysis } from "./polymarket-catalog-analyses.functions";

const KICK = Date.parse("2026-11-03T02:00:00Z");
const row = (status: string, extra: Record<string, unknown> = {}) => ({
  status, scheduled_at: new Date(KICK).toISOString(), fetched_at: new Date(KICK - 60_000).toISOString(),
  live_updated_at: null as string | null, ...extra,
});
const form = (played: number, wins: number) => ({
  played, wins, losses: played - wins, lastFive: [] as ("W" | "L")[],
  last30Days: { played, wins }, last90Days: { played, wins }, trend: "stable" as const,
});
const insight = (a: number, aw: number, b: number, bw: number): PregameInsight => ({
  type: "insufficient", pickTeamId: null, pickTeamName: null, title: "", reason: "",
  probability1: null, confidenceLabel: "", evidence: [], strengths: [], risks: [],
  form1: form(a, aw), form2: form(b, bw), h2h: { total: 0, team1Wins: 0, team2Wins: 0 },
  rank1: null, rank2: null, rankingDate: null, rankingSource: null,
});

describe("pre-game pick survives status transitions", () => {
  it("upcoming → awaiting official start → live keeps the pick eligible", () => {
    expect(pregamePickEligible(row("upcoming"), KICK - 10 * 60_000)).toBe(true);
    expect(pregamePickEligible(row("upcoming"), KICK + 3 * 60_000)).toBe(true);
    expect(boardBucket(row("upcoming"), KICK + 3 * 60_000)).toBe("awaiting"); // not live by the clock
    const live = row("live", { live_updated_at: new Date(KICK + 4 * 60_000).toISOString() });
    expect(pregamePickEligible(live, KICK + 5 * 60_000)).toBe(true);
  });
  it("a rescheduled or stale-check postponed fixture keeps its pick", () => {
    expect(pregamePickEligible(row("postponed"), KICK - 60_000)).toBe(true);
    expect(pregamePickEligible(row("postponed", { fetched_at: new Date(KICK - 5 * 3600_000).toISOString() }), KICK)).toBe(true);
  });
  it("finished, cancelled, no kickoff or past the window never show a pick", () => {
    expect(pregamePickEligible(row("finished"), KICK)).toBe(false);
    expect(pregamePickEligible(row("cancelled"), KICK)).toBe(false);
    expect(pregamePickEligible(row("upcoming", { scheduled_at: null }), KICK)).toBe(false);
    expect(pregamePickEligible(row("live"), KICK + PREGAME_PICK_WINDOW_MS + 1)).toBe(false);
  });
  it("the evidence cut-off is the same before kickoff and during live play", () => {
    const h: HistoricResult[] = [
      { id: "old", status: "finished", scheduledAt: "2026-11-01T00:00:00Z", team1Id: "a", team2Id: "b", team1Score: 2, team2Score: 0 },
      { id: "eve", status: "finished", scheduledAt: "2026-11-02T12:00:00Z", team1Id: "a", team2Id: "b", team1Score: 0, team2Score: 2 },
      { id: "fut", status: "finished", scheduledAt: "2026-11-03T03:00:00Z", team1Id: "a", team2Id: "b", team1Score: 0, team2Score: 2 },
    ];
    const before = historyBeforeKickoff(h, KICK, KICK - 30 * 60_000).map((x) => x.id);
    const during = historyBeforeKickoff(h, KICK, KICK + 2 * 3600_000).map((x) => x.id);
    expect(before).toEqual(["old"]);
    expect(during).toEqual(before);
  });
});

describe("pick memory across refetches", () => {
  it("keeps a previously received pick when the next answer omits it", () => {
    expect(mergePickMemory({ m1: "A" }, {}, ["m1"])).toEqual({ m1: "A" });
    expect(mergePickMemory({ m1: "A" }, undefined, ["m1"])).toEqual({ m1: "A" });
  });
  it("a fresh answer wins and dropped fixtures are forgotten", () => {
    expect(mergePickMemory({ m1: "A", m2: "B" }, { m1: "C" }, ["m1"])).toEqual({ m1: "C" });
  });
  it("never invents an entry it did not receive (live without pick stays empty)", () => {
    expect(mergePickMemory({}, {}, ["m1"])).toEqual({});
  });
});

describe("green highlight only for a real selection", () => {
  it("vivid green classes only when a team is selected", () => {
    expect(pickClasses(true).name).toContain("text-pick");
    expect(pickClasses(true).box).toContain("border-pick");
    expect(pickClasses(false).name).not.toContain("pick");
    expect(pickClasses(false).box).not.toContain("pick");
  });
  it("no evidence → no selection → neutral", () => {
    const r = assessPregame(insight(0, 0, 0, 0), "A", "B");
    expect(pickDisplay(r).side).toBeNull();
  });
  it("unregistered exploratory opinion no longer becomes a highlighted winner", () => {
    const r = assessPregame(insight(10, 8, 10, 2), "A", "B");
    expect(r.kind).toBe("exploratory_form");
    expect(pickDisplay(r)).toMatchObject({ side: null, tier: "none" });
  });
});

describe("Gamma-only game after its start", () => {
  const report = (status: CatalogGameAnalysis["status"]): CatalogGameAnalysis => ({
    marketId: "m", status, team1Matches: 10, team1Wins: 8, team2Matches: 10, team2Wins: 2,
    team1Id: "a", team2Id: "b", h2h: { total: 0, team1Wins: 0, team2Wins: 0 },
    source: "PandaScore historical series", explanation: "",
    assessment: assessPregame(insight(10, 8, 10, 2), "A", "B"),
  });
  it("never turns analyzed exploratory Gamma data into a recommended side", () => {
    expect(getCatalogPrimaryPick(report("analyzed"))).toBeNull();
    expect(getCatalogPrimaryPick(report("started"))).toBeNull();
  });
});

describe("odds never change the prediction", () => {
  it("assessment has no odds input and is deterministic", () => {
    const a = assessPregame(insight(6, 4, 6, 2), "A", "B");
    const b = assessPregame(insight(6, 4, 6, 2), "A", "B");
    expect(a).toEqual(b);
    expect(assessPregame.length).toBe(3);
  });
});
