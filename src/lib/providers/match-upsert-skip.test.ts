import { describe, expect, it } from "vitest";
import { closedRowUnchanged, type ComparableMatchRow } from "./match-upsert-skip";

const row: ComparableMatchRow = {
  status: "finished", scheduled_at: "2026-11-01T16:00:00Z", format: "bo3", stage: "Playoffs",
  team1_id: "a", team2_id: "b", tournament_id: "t", team1_score: 2, team2_score: 1, is_lan: null, source_url: "https://x/1",
};

describe("closedRowUnchanged", () => {
  it("skips an identical closed fixture, whatever the timestamp spelling", () => {
    expect(closedRowUnchanged(row, { ...row })).toBe(true);
    expect(closedRowUnchanged({ ...row, scheduled_at: "2026-11-01T16:00:00+00:00" }, { ...row, scheduled_at: "2026-11-01T16:00:00.000Z" })).toBe(true);
    expect(closedRowUnchanged({ ...row, status: "cancelled", team1_score: null, team2_score: null }, { ...row, status: "cancelled", team1_score: null, team2_score: null })).toBe(true);
  });
  it("never skips a new row, an open fixture or a status change", () => {
    expect(closedRowUnchanged(null, row)).toBe(false);
    expect(closedRowUnchanged({ ...row, status: "upcoming" }, { ...row, status: "upcoming" })).toBe(false);
    expect(closedRowUnchanged({ ...row, status: "live" }, { ...row, status: "live" })).toBe(false);
    expect(closedRowUnchanged({ ...row, status: "postponed" }, { ...row, status: "postponed" })).toBe(false);
    expect(closedRowUnchanged({ ...row, status: "cancelled" }, row)).toBe(false);
  });
  it("writes when any imported column differs", () => {
    const changes: Partial<ComparableMatchRow>[] = [
      { team1_score: 1 }, { team2_score: 2 }, { scheduled_at: "2026-11-01T17:00:00Z" }, { format: "bo5" }, { stage: "Final" },
      { team1_id: "c" }, { team2_id: "c" }, { tournament_id: "u" }, { is_lan: true }, { source_url: "https://x/2" },
    ];
    for (const c of changes) expect(closedRowUnchanged(row, { ...row, ...c })).toBe(false);
  });
});
