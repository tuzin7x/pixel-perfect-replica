import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mlDatasetVersions } from "./ml-platform.server";

const now = Date.parse("2026-11-14T00:30:00Z");
const rows = [
  { id: "up", status: "upcoming", scheduled_at: "2026-11-14T10:00:00Z", fetched_at: "2026-11-14T00:00:00Z", format: "BO3", team1_id: "a", team2_id: "b", tournament: { tier: "c" } },
  { id: "blast", status: "postponed", scheduled_at: "2026-11-14T08:00:00Z", fetched_at: "2026-11-14T00:27:00Z", format: "BO3", team1_id: "spirit", team2_id: "mouz", tournament: { tier: "s" } },
  { id: "stale", status: "postponed", scheduled_at: "2026-11-14T09:00:00Z", fetched_at: "2026-11-13T20:00:00Z", format: "BO3", team1_id: "c", team2_id: "d", tournament: { tier: "d" } },
];
/** In-memory query that APPLIES the equality filters (review of audit Z0): with no-op filters the test
 * passed even with `.eq("status","upcoming")`, the very bug of the incident. */
function q(table: string) {
  let data: any[] = table === "matches" ? rows : [];
  const c: any = { select: () => c, not: () => c, gt: () => c, lte: () => c, limit: () => c, order: () => c,
    in: (col: string, vals: unknown[]) => { data = data.filter(r => !(col in r) || vals.includes(r[col])); return c; },
    eq: (col: string, val: unknown) => { data = data.filter(r => !(col in r) || r[col] === val); return c; },
    then: (res: (x: unknown) => unknown) => Promise.resolve(res({ data, error: null })) };
  return c;
}
describe("ML dataset forecasts confirmed reschedules (audit F07/Z0)", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
  afterEach(() => vi.useRealTimers());
  it("includes the BLAST-like confirmed reschedule, drops the stale one, and never ships status/fetched_at to the runner", async () => {
    const out = await mlDatasetVersions({ from: q } as any, now);
    expect(out.upcoming.map((m: any) => m.id).sort()).toEqual(["blast", "up"]);
    expect(out.upcoming.every((m: any) => !("status" in m) && !("fetched_at" in m))).toBe(true);
    expect(out.upcoming.find((m: any) => m.id === "blast")).toMatchObject({ team1_id: "spirit", team2_id: "mouz", format: "BO3", tier: "s" });
  });
});
