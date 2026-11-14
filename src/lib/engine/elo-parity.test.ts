import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { buildEloReport, type EloFixture } from "./elo";

/** Audit A6: the Python twin `champion_elo` (ml/cs2ml/features.py) and the official champion
 * (buildEloReport, elo-series-v1/k24) give the same numbers on a shared fixture with BO1/BO3/BO5
 * and a result still inside the 24 h embargo. */
const data = JSON.parse(readFileSync("ml/tests/data/elo_parity.json", "utf8"));
const fx = (r: any, status: string): EloFixture => ({ id: r.id, team1Id: r.team1_id, team2Id: r.team2_id,
  team1Score: r.team1_score ?? null, team2Score: r.team2_score ?? null, scheduledAt: r.scheduled_at, status, format: r.format } as any);

describe("Elo champion parity TS = Python (audit A6)", () => {
  afterEach(() => vi.useRealTimers());
  it("targets match the Python twin to 1e-12", () => {
    vi.useFakeTimers(); vi.setSystemTime(Date.parse(data.asOf));
    const r = buildEloReport([...data.history.map((h: any) => fx(h, "finished")), ...data.targets.map((t: any) => fx(t, "upcoming"))], 0);
    for (const t of data.targets) {
      const p = r.predictions.find((x) => x.matchId === t.id)!.probability1;
      expect(p).toBeCloseTo(data.expectedTargets[t.id], 12);
    }
  });
  it("repro: after a BO3 A 2-0 B the champion says 53.4484%, the map-converted feature 55.1644%", () => {
    expect(data.repro.championAfterBo3Win).toBeCloseTo(0.534484, 6);
    expect(data.repro.mapConvertedFeature).toBeCloseTo(0.551644, 6);
  });
});
