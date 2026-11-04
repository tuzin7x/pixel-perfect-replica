import { describe, expect, it } from "vitest";
import { evaluateProspectiveElo, prospectiveEloValidated,
  ELO_PROSPECTIVE_MIN_N, type EloProspectiveRow } from "./elo-prospective";

const start = Date.parse("2026-11-01T00:00:00Z");
const H = 3_600_000;
const row = (i: number, p = .8, won = true): EloProspectiveRow => {
  const at = start + i * H;
  return {
    id: `forecast-${i}`, match_id: `match-${i}`,
    model_version_id: "elo-series-v1", is_pre_match: true,
    created_at: new Date(at - H).toISOString(),
    resolved_at: new Date(at + H).toISOString(),
    team1_win_prob: p, actual_winner_team_id: won ? "a" : "b",
    inputs_snapshot: {
      source: "internal_finished_matches", version: "elo-series-v1",
      fixtureScheduledAt: new Date(at).toISOString(), team1Id: "a", team2Id: "b",
    },
  };
};
const clock = start + 300 * H;

describe("prospective Elo validation", () => {
  it("does not confuse retrospective walk-forward evaluation with genuine prospective outcomes", () => {
    const scored = evaluateProspectiveElo(Array.from({ length: 24 }, (_, i) => row(i, .65, i % 2 === 0)), clock);
    expect(scored).toMatchObject({ n: 24, recorded: 24, pending: 0, excluded: 0, eligible: false });
    expect(scored.reason).toContain("176");
    expect(scored.brier).toBeGreaterThan(0);
  });

  it("excludes forecasts recorded late, settled too early, with invalid results or missing frozen identities", () => {
    const valid = row(1);
    const bad: EloProspectiveRow[] = [
      { ...row(2), created_at: (row(2).inputs_snapshot as { fixtureScheduledAt: string }).fixtureScheduledAt },
      { ...row(3), resolved_at: row(3).created_at },
      { ...row(4), actual_winner_team_id: "unknown" },
      { ...row(5), inputs_snapshot: null },
      { ...row(6), inputs_snapshot: { ...(row(6).inputs_snapshot as object), version: "other" } },
      { ...row(7), is_pre_match: false },
      { ...row(8), team1_win_prob: 1 },
      { ...row(9), team1_win_prob: .0 },
      { ...row(10), model_version_id: "v5" },
    ];
    const evaluated = evaluateProspectiveElo([valid, ...bad], clock);
    expect(evaluated).toMatchObject({ recorded: 10, n: 1, excluded: 9 });
  });

  it("does not count results not yet settled at the evaluation cutoff", () => {
    const a = row(0), b = row(1);
    const asOf = Date.parse(a.resolved_at!);
    const evaluated = evaluateProspectiveElo([a, b], asOf);
    expect(evaluated.n).toBe(1);
    expect(evaluated.pending).toBe(1);
    const future = { ...a, id: "new", match_id: "new", resolved_at: new Date(clock + H).toISOString() };
    expect(evaluateProspectiveElo([a, future], clock).n).toBe(1);
  });

  it("excludes every duplicate match from the score and does not reward duplicates", () => {
    const a = row(0), duplicate = { ...a, id: "copy", team1_win_prob: .99 };
    const scored = evaluateProspectiveElo([a, duplicate, row(1)], clock);
    expect(scored).toMatchObject({ n: 1, duplicated: 2, eligible: false });
  });

  it("qualifies only with enough good, truly prospective observations and an above-chance confidence interval", () => {
    const approved = Array.from({ length: ELO_PROSPECTIVE_MIN_N }, (_, i) => row(i, .8, i % 10 !== 0));
    const evaluated = evaluateProspectiveElo(approved, clock);
    expect(evaluated.n).toBe(200);
    expect(evaluated.decided).toBe(200);
    expect(evaluated.accuracy).toBe(.9);
    expect(evaluated.brier).toBeCloseTo(.1);
    expect(evaluated.wilson95!.lower).toBeGreaterThan(.5);
    expect(evaluated.eligible).toBe(true);
    expect(prospectiveEloValidated({ n: 40, decided: 40, brier: .1, wilsonLower: .7 })).toBe(false);
    expect(prospectiveEloValidated({ n: 200, decided: 200, brier: .245, wilsonLower: .7 })).toBe(false);
    expect(prospectiveEloValidated({ n: 200, decided: 200, brier: .20, wilsonLower: .5 })).toBe(false);
    expect(prospectiveEloValidated({ n: 200, decided: 200, brier: -.1, wilsonLower: .7 })).toBe(false);
    expect(prospectiveEloValidated({ n: 200, decided: 200, brier: .2, wilsonLower: null })).toBe(false);
    expect(prospectiveEloValidated({ n: 200, decided: 10, brier: .2, wilsonLower: .7 })).toBe(false);
  });

  it("stays in abstention if enough matches have poor calibration", () => {
    const bad = Array.from({ length: 200 }, (_, i) => row(i, .75, i % 2 === 0));
    const evaluated = evaluateProspectiveElo(bad, clock);
    expect(evaluated.eligible).toBe(false);
    expect(evaluated.reason).toContain("Calibração");
  });

  it("never uses future settlements to change a past gate", () => {
    const baseline = Array.from({ length: 190 }, (_, i) => row(i, .7, i % 5 !== 0));
    const now = start + 195 * H;
    const extra = Array.from({ length: 20 }, (_, i) => row(i + 196, .9, true));
    const original = evaluateProspectiveElo(baseline, now);
    const withFuture = evaluateProspectiveElo([...baseline, ...extra], now);
    expect(withFuture.n).toBe(original.n);
    expect(withFuture.brier).toBe(original.brier);
    expect(withFuture.eligible).toBe(original.eligible);
    expect(withFuture.recorded).toBe(210);
    expect(withFuture.pending).toBe(20);
  });
});
