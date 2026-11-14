/**
 * Picks already in the ledger, shown with the first screen of the Painel (performance v2,
 * 2026-11-10). R18: the early pick is the frozen ledger row, rendered by the same code as the
 * dossier's; nothing is derived and the dossier always wins.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { botPickVisual } from "./bot-pick-presentation";
import { pickValueView } from "./board-view";
import { recordedOpenPick } from "./closed-match-pick";
import { frozenBotPickFromOpinion, type FrozenBotOpinion } from "./frozen-bot-pick";
import { boardInsightsNow, ledgerOnlyInsight, recordedInsights, withDossiers } from "./recorded-insights";
import { fallbackPickSampleOk } from "./engine/sample-gate";
import { mlPickView } from "./engine/ml-pick";
import { ensemblePickView } from "./engine/ensemble-pick";

const now = Date.parse("2026-11-10T15:00:00Z");
const match = { id: "m1", team1_id: "t1", team2_id: "t2" };
const row: FrozenBotOpinion = {
  match_id: "m1", team1_id: "t1", team2_id: "t2", picked_team_id: "t2",
  scheduled_at: "2026-11-10T18:00:00Z", recorded_at: "2026-11-09T18:03:11Z",
  kind: "recorded_model", basis: "model", outcome: "pending", inputs: { probability1: 0.306 },
};

describe("recordedInsights", () => {
  it("gives a fixture the frozen ledger pick, and the card renders it exactly like the dossier's", () => {
    const early = recordedInsights([match, { id: "m2", team1_id: "a", team2_id: "b" }], { m1: row }, now);
    expect([...early.keys()]).toEqual(["m1"]);
    const insight = early.get("m1")!;
    expect(insight.frozenBotPick).toEqual(frozenBotPickFromOpinion(row, match, now));
    const visual = botPickVisual({ insight, team1: "Alpha", team2: "Beta", live: false, eligible: true });
    expect(visual).toMatchObject({ name: "Beta", percent: 69.4, kind: "validated" });
    // Same result as the match page's early box and as a dossier that carries the same frozen row.
    expect(visual).toEqual(recordedOpenPick(row, match, "Alpha", "Beta", now));
    const dossier = { ...ledgerOnlyInsight(insight.frozenBotPick!), type: "model" as const, probability1: 0.9, pickTeamName: "Alpha" };
    expect(botPickVisual({ insight: dossier, team1: "Alpha", team2: "Beta", live: false, eligible: true })).toEqual(visual);
    // Status never erases it, eligibility still gates it (schedule-board decides, not this module).
    expect(botPickVisual({ insight, team1: "Alpha", team2: "Beta", live: true, eligible: true })).toEqual(visual);
    expect(botPickVisual({ insight, team1: "Alpha", team2: "Beta", live: false, eligible: false })).toBeNull();
  });

  it("carries nothing else: no assessment, no form, no ML or ensemble forecast, no value without a quote", () => {
    const insight = recordedInsights([match], { m1: row }, now).get("m1")!;
    expect(insight.assessment).toBeUndefined();
    expect(insight.mlForecast).toBeUndefined();
    expect(insight.ensembleP1).toBeUndefined();
    expect(insight.probability1).toBeNull();
    expect(insight.pickTeamId).toBeNull();
    expect(fallbackPickSampleOk(insight.form1, insight.form2)).toBe(false);
    expect(mlPickView(insight.mlForecast, "Alpha", "Beta", false)).toBeNull();
    expect(ensemblePickView(insight.ensembleP1, "Alpha", "Beta", false, false)).toBeNull();
    expect(pickValueView(insight, undefined, "m1", now)).toBeNull();
  });

  it("gives no entry without a counted ledger pick (the fixture waits for its dossier)", () => {
    const none = (o: FrozenBotOpinion | undefined, m = match) => recordedInsights([m], o ? { m1: o } : {}, now).size;
    expect(none(undefined)).toBe(0);
    expect(recordedInsights([match], undefined, now).size).toBe(0);
    expect(recordedInsights([match], null, now).size).toBe(0);
    expect(none({ ...row, outcome: "void" })).toBe(0);
    expect(none({ ...row, outcome: "abstained", picked_team_id: null })).toBe(0);
    // legacy / preliminary opinion: not a ledger tier
    expect(none({ ...row, kind: "preliminary", basis: null })).toBe(0);
    // recorded after kickoff, or "recorded" in the future: integrity fails
    expect(none({ ...row, recorded_at: "2026-11-10T18:30:00Z" })).toBe(0);
    expect(none({ ...row, recorded_at: "2026-11-10T16:00:00Z" })).toBe(0);
    // the fixture's teams changed since the pick was recorded
    expect(none(row, { id: "m1", team1_id: "t1", team2_id: "t9" })).toBe(0);
    expect(none(row, { id: "m1", team1_id: null as unknown as string, team2_id: "t2" })).toBe(0);
  });

  it("the dossier always replaces the early entry", () => {
    const early = recordedInsights([match], { m1: row }, now);
    const dossier = { ...ledgerOnlyInsight(early.get("m1")!.frozenBotPick!), title: "dossiê" };
    const merged = withDossiers(early, { m1: dossier, m3: dossier });
    expect(merged.get("m1")).toBe(dossier);
    expect(merged.get("m3")).toBe(dossier);
    expect(withDossiers(early, {}).get("m1")).toBe(early.get("m1"));
    // the early map itself is never mutated
    expect(early.get("m1")!.title).toBe("");
  });
});

describe("boardInsightsNow (what the Painel calls)", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("reads the real clock: a row dated after NOW is not a pick yet, and is one once the clock passes it", () => {
    vi.useFakeTimers();
    // one minute BEFORE the row's recording time: integrity fails, exactly as in the dossier
    vi.setSystemTime(Date.parse(row.recorded_at) - 60_000);
    expect(boardInsightsNow([match], { m1: row }, {}).size).toBe(0);
    vi.setSystemTime(Date.parse(row.recorded_at) + 60_000);
    const shown = boardInsightsNow([match], { m1: row }, {});
    expect([...shown.keys()]).toEqual(["m1"]);
    expect(shown.get("m1")!.frozenBotPick).toEqual(frozenBotPickFromOpinion(row, match, Date.now()));
  });

  it("puts the dossiers already received over the ledger-only entries", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    // as the server builds it: the same frozen row, with its ledger state (audit Z3)
    const dossier = { ...ledgerOnlyInsight(frozenBotPickFromOpinion(row, match, now)!), title: "dossiê", ledgerState: { kind: "pick" as const } };
    const merged = boardInsightsNow([match], { m1: row }, { m1: dossier, m3: dossier });
    expect(merged.get("m1")).toBe(dossier);
    expect(merged.get("m3")).toBe(dossier);
    expect(boardInsightsNow([match], null, { m3: dossier }).get("m3")).toBe(dossier);
  });
});
