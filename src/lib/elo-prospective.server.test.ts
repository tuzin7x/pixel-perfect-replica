import { describe, expect, it } from "vitest";
import { loadProspectiveElo } from "./elo-prospective.server";

const base = Date.parse("2026-11-03T20:00:00Z");
const mk = (n: number) => ({
  id: String(n), match_id: "game-" + n, model_version_id: "elo-series-v1", is_pre_match: true,
  created_at: new Date(base - 2 * 3_600_000).toISOString(),
  resolved_at: new Date(base + 3_600_000).toISOString(),
  team1_win_prob: .65, actual_winner_team_id: "a",
  inputs_snapshot: { source: "internal_finished_matches", version: "elo-series-v1",
    fixtureScheduledAt: new Date(base).toISOString(), team1Id: "a", team2Id: "b" },
});
function mock(rows: ReturnType<typeof mk>[], failure = false) {
  const calls: Array<{table: string; range: [number, number]}> = [];
  const columns: string[] = [];
  return {
    calls, columns,
    from(table: string) {
      const query = {
        select(_cols: string) { columns.push(_cols); return query; },
        eq(_key: string, _value: unknown) { return query; },
        order(_field: string, _opts: unknown) { return query; },
        async range(start: number, end: number) {
          calls.push({ table, range: [start, end] });
          return { data: failure ? null : rows.slice(start, end + 1),
            error: failure ? { message: "offline" } : null };
        },
      };
      return query;
    },
  };
}
describe("read-only Elo prospective ledger", () => {
  it("reads immutable registered predictions with pagination and no updates", async () => {
    const state = mock(Array.from({ length: 501 }, (_, i) => mk(i)));
    const result = await loadProspectiveElo(state, base + 2 * 3_600_000);
    expect(result.metrics.n).toBe(501);
    expect(result.truncated).toBe(false);
    expect(state.columns[0]).toContain("match:matches(format,stage)");
    expect(state.calls).toEqual([
      { table: "predictions", range: [0, 499] },
      { table: "predictions", range: [500, 999] },
    ]);
  });
  it("does not create fake metrics if database reads fail", async () => {
    await expect(loadProspectiveElo(mock([], true))).rejects.toThrow("Não foi possível verificar");
  });
  it("cannot approve results that had not yet settled", async () => {
    const result = await loadProspectiveElo(mock([mk(1)]), base);
    expect(result.metrics).toMatchObject({ n: 0, pending: 1, eligible: false });
  });
});
