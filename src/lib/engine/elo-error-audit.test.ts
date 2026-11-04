import { describe, expect, it } from "vitest";
import { evaluateProspectiveElo, type EloProspectiveRow } from "./elo-prospective";

const T = Date.parse("2026-11-03T16:00:00.000Z"), H = 3_600_000;
const asOf = T + 12 * H;
const forecast = (id: string, p: number, win: boolean, format: string, gap: number,
  recent: [number, number, number, number] | null = null): EloProspectiveRow => {
  const base = { source: "internal_finished_matches", version: "elo-series-v1",
    fixtureScheduledAt: new Date(T).toISOString(), team1Id: "A", team2Id: "B",
    team1Rating: 1500, team2Rating: 1500 - gap };
  const recentForm = recent ? {
    cutoffAt: new Date(T - 25 * H).toISOString(), embargoHours: 24, maxSeries: 5,
    team1: { played: recent[0], wins: recent[1] },
    team2: { played: recent[2], wins: recent[3] },
  } : undefined;
  return { id, match_id: id, model_version_id: "elo-series-v1", is_pre_match: true,
    created_at: new Date(T - H).toISOString(), resolved_at: new Date(T + 2 * H).toISOString(),
    team1_win_prob: p, actual_winner_team_id: win ? "A" : "B",
    match: { format }, inputs_snapshot: { ...base, ...(recentForm ? { recentForm } : {}) } };
};

describe("Elo error diagnostics use only integrity-checked, frozen probabilities", () => {
  it("groups format, rating gap, prediction confidence and embargoed recent form", () => {
    const rows = [
      forecast("a", .52, true, "BO1", 12, [5, 5, 5, 5]),
      forecast("b", .58, false, "BO3", 75, [5, 4, 5, 1]),
      forecast("c", .63, true, "BO3", 140),
      forecast("d", .73, false, "BO5", 140, [2, 2, 5, 0]),
    ];
    const m = evaluateProspectiveElo(rows, asOf);
    expect(m).toMatchObject({ n: 4, correct: 2, decided: 4 });
    expect(m.diagnostics.byFormat.BO1).toMatchObject({ n: 1, correct: 1, accuracy: 1 });
    expect(m.diagnostics.byFormat.BO3).toMatchObject({ n: 2, correct: 1, accuracy: .5 });
    expect(m.diagnostics.byFormat.BO5).toMatchObject({ n: 1, correct: 0, accuracy: 0 });
    expect(m.diagnostics.byRatingGap["0–49 Elo"].n).toBe(1);
    expect(m.diagnostics.byRatingGap["50–99 Elo"].n).toBe(1);
    expect(m.diagnostics.byRatingGap["100+ Elo"].n).toBe(2);
    expect(m.diagnostics.byConfidence["50–54%"].n).toBe(1);
    expect(m.diagnostics.byConfidence["55–59%"].n).toBe(1);
    expect(m.diagnostics.byConfidence["60–64%"].n).toBe(1);
    expect(m.diagnostics.byConfidence["65%+"].n).toBe(1);
    expect(m.diagnostics.byRecentForm["Diferença <20 pp"].n).toBe(1);
    expect(m.diagnostics.byRecentForm["Diferença ≥20 pp"].n).toBe(1);
    expect(m.diagnostics.byRecentForm["Sem forma congelada"].n).toBe(2);
    expect(m.diagnostics.byFormat.BO3.brier).toBeCloseTo(((.58-0)**2+(.63-1)**2)/2);
  });

  it("cannot score an unrecorded, invalid or future-settled result in a segment", () => {
    const base = forecast("valid", .7, true, "BO3", 50);
    const bad = {
      ...forecast("late", .7, true, "BO1", 80),
      created_at: new Date(T + 1).toISOString(),
    };
    const future = {
      ...forecast("future", .7, true, "BO5", 160),
      resolved_at: new Date(asOf + H).toISOString(),
    };
    const m = evaluateProspectiveElo([base, bad, future], asOf);
    expect(m).toMatchObject({ n: 1, excluded: 1, pending: 1 });
    expect(m.diagnostics.byFormat).toMatchObject({
      BO1: { n: 0, accuracy: null, brier: null },
      BO3: { n: 1 }, BO5: { n: 0 },
    });
  });

  it("prefers frozen match format and does not use a later official format to override it", () => {
    const old = forecast("old", .6, false, "BO1", 35);
    const newer = { ...forecast("new", .65, true, "BO1", 75),
      inputs_snapshot: { ...(forecast("new", .65, true, "BO1", 75).inputs_snapshot as object), matchFormat: "BO3" } };
    const m = evaluateProspectiveElo([old, newer], asOf);
    expect(m.diagnostics.byFormat.BO1.n).toBe(1);
    expect(m.diagnostics.byFormat.BO3.n).toBe(1);
  });

  it("does not fabricate recent-form evidence for old forecasts or fewer than 3 games", () => {
    const x = forecast("old", .58, false, "BO3", 30);
    const tiny = forecast("tiny", .66, true, "BO3", 30, [2, 2, 5, 0]);
    const invalid = forecast("invalid", .66, true, "BO3", 30, [5, 7, 5, 0]);
    const m = evaluateProspectiveElo([x, tiny, invalid], asOf);
    expect(m.diagnostics.byRecentForm["Sem forma congelada"].n).toBe(3);
  });

  it("rejects future-observed recent form even if the prediction outcome was legitimate", () => {
    const old = forecast("a", .65, true, "BO3", 20, [5, 4, 5, 1]);
    const snapshot = old.inputs_snapshot as Record<string, unknown>;
    const forged = { ...old, inputs_snapshot: {
      ...snapshot, recentForm: {
        ...(snapshot["recentForm"] as object),
        cutoffAt: new Date(T - 10 * H).toISOString(),
      },
    } };
    const m = evaluateProspectiveElo([forged], asOf);
    expect(m.n).toBe(1);
    expect(m.diagnostics.byRecentForm["Sem forma congelada"].n).toBe(1);
    expect(m.diagnostics.byRecentForm["Diferença ≥20 pp"].n).toBe(0);
  });

  it("uses frozen provider phase for new forecasts and official phase only for old descriptive rows", () => {
    const legacy = { ...forecast("legacy", .6, false, "BO3", 30),
      match: { format: "BO3", stage: "Group A" } };
    const recent = { ...forecast("recent", .65, true, "BO3", 75),
      match: { format: "BO3", stage: "Group Stage" },
      inputs_snapshot: {
        ...(forecast("recent", .65, true, "BO3", 75).inputs_snapshot as object),
        matchStage: "Playoffs",
      } };
    const unknown = { ...forecast("unknown", .6, true, "BO1", 30),
      match: { format: "BO1", stage: "Main Stage" } };
    const m = evaluateProspectiveElo([legacy, recent, unknown], asOf);
    expect(m.diagnostics.byStage["Grupos / Play-In"].n).toBe(1);
    expect(m.diagnostics.byStage["Playoffs"].n).toBe(1);
    expect(m.diagnostics.byStage["Fase desconhecida"].n).toBe(1);
    expect(m.diagnostics.byStage["Playoffs"].correct).toBe(1);
  });

  it("measures earlier group-to-playoff improvement only from an as-of frozen snapshot", () => {
    const original = forecast("shift", .63, true, "BO3", 110);
    const base = original.inputs_snapshot as Record<string, unknown>;
    const trajectory = {
      version: "stage-trajectory-v1",
      tournamentId: "event-1", stageAtRecording: "Playoffs",
      phaseAtRecording: "playoff",
      recordedAt: new Date(T - 2 * H).toISOString(),
      resultCutoffAt: new Date(T - 26 * H).toISOString(),
      team1: { group: { played: 4, wins: 1 }, playoff: { played: 4, wins: 4 } },
      team2: { group: { played: 2, wins: 2 }, playoff: { played: 4, wins: 1 } },
    };
    const approved = { ...original,
      inputs_snapshot: { ...base, matchStage: "Playoffs", stageTrajectory: trajectory } };
    const without = { ...forecast("without", .6, false, "BO3", 40) };
    const forged = { ...forecast("forged", .7, false, "BO3", 35),
      inputs_snapshot: { ...base, stageTrajectory: {
        ...trajectory, resultCutoffAt: new Date(T - 10 * H).toISOString(),
      } } };
    const m = evaluateProspectiveElo([approved, without, forged], asOf);
    expect(m.diagnostics.byStageTrajectory["Melhora prévia entre fases"].n).toBe(1);
    expect(m.diagnostics.byStageTrajectory["Histórico de fases insuficiente"].n).toBe(2);
    expect(m.diagnostics.byStageTrajectory["Melhora prévia entre fases"].brier)
      .toBeCloseTo((.63 - 1) ** 2);
  });

  it("does not label a previous stage comparison as improvement without enough results", () => {
    const a = forecast("not-improved", .72, true, "BO3", 40);
    const t = {
      version: "stage-trajectory-v1", tournamentId: "event-1",
      recordedAt: new Date(T - 2 * H).toISOString(),
      resultCutoffAt: new Date(T - 26 * H).toISOString(),
      team1: { group: { played: 3, wins: 3 }, playoff: { played: 3, wins: 1 } },
      team2: { group: { played: 3, wins: 2 }, playoff: { played: 3, wins: 2 } },
    };
    const m = evaluateProspectiveElo([{
      ...a, inputs_snapshot: { ...(a.inputs_snapshot as object), stageTrajectory: t },
    }], asOf);
    expect(m.diagnostics.byStageTrajectory["Sem melhora prévia"].n).toBe(1);
  });

  it("keeps explicitly unknown frozen stage and format instead of backfilling later labels", () => {
    const baseline = forecast("unknown-frozen", .61, true, "BO3", 45);
    const row = {
      ...baseline,
      match: {format:"BO3",stage:"Playoffs"},
      inputs_snapshot: {
        ...(baseline.inputs_snapshot as object),
        matchStage:null,matchFormat:null,
      },
    };
    const scored = evaluateProspectiveElo([row], asOf);
    expect(scored.n).toBe(1);
    expect(scored.diagnostics.byStage["Fase desconhecida"].n).toBe(1);
    expect(scored.diagnostics.byStage["Playoffs"].n).toBe(0);
    expect(scored.diagnostics.byFormat["Sem formato"].n).toBe(1);
    expect(scored.diagnostics.byFormat.BO3.n).toBe(0);
  });

  it("excludes both duplicated predictions from all segments, not only headline count", () => {
    const x = forecast("repeat", .75, true, "BO3", 10);
    const copy = { ...x, id: "other", team1_win_prob: .99 };
    const m = evaluateProspectiveElo([x, copy, forecast("unique", .58, false, "BO1", 15)], asOf);
    expect(m).toMatchObject({ n: 1, duplicated: 2 });
    expect(m.diagnostics.byFormat.BO3.n).toBe(0);
    expect(m.diagnostics.byConfidence["65%+"].n).toBe(0);
    expect(m.diagnostics.byFormat.BO1.n).toBe(1);
  });
});
