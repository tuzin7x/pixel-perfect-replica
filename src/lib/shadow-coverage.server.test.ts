/**
 * Review 2026-11-14: the admin coverage QUERY must read confirmed reschedules (status `postponed` plus
 * `fetched_at`) and the record time of each row (`created_at`, drift rule R16). The mock applies the
 * filters and the column list, so dropping any of them reads other rows and this test fails (same idea
 * as ml-dataset-reschedule.test.ts). Reading only `upcoming` is what hid the tier-S gap (audit Z0).
 */
import { describe, expect, it } from "vitest";
import { loadShadowCoverage } from "./shadow-coverage.server";

type Row = Record<string, unknown>;
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let cols: string[] | null = null;
      let max = Infinity;
      const ts = (v: unknown) => (typeof v === "string" ? Date.parse(v) : NaN);
      const q = {
        select(c: string) { cols = c.split(",").map(x => x.trim()); return q; },
        in(k: string, v: unknown[]) { rows = rows.filter(r => v.includes(r[k])); return q; },
        eq(k: string, v: unknown) { rows = rows.filter(r => r[k] === v); return q; },
        not(k: string, op: string, v: unknown) { if (op === "is" && v === null) rows = rows.filter(r => r[k] != null); return q; },
        gt(k: string, v: string) { rows = rows.filter(r => ts(r[k]) > Date.parse(v)); return q; },
        lte(k: string, v: string) { rows = rows.filter(r => ts(r[k]) <= Date.parse(v)); return q; },
        order() { return q; },
        limit(n: number) { max = n; return q; },
        then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) {
          const data = rows.slice(0, max).map(r => (cols ? Object.fromEntries(cols.map(c => [c, r[c]])) : r));
          return Promise.resolve({ data, error: null }).then(ok, ko);
        },
      };
      return q;
    },
  };
}

const NOW = Date.parse("2026-11-14T12:10:00Z");
const fx = (id: string, status: string, at: string, fetched: string) =>
  ({ id, status, scheduled_at: at, fetched_at: fetched, format: "BO3", team1_id: "a", team2_id: "b" });
const pair = (match_id: string, at: string, created: string) => ["champ", "chal"].map(model_version =>
  ({ match_id, model_version, team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: at, created_at: created, outcome: "pending" }));

describe("loadShadowCoverage (admin query)", () => {
  it("reads upcoming and confirmed reschedules, and keeps rows of a same-day slip", async () => {
    const db = fakeDb({
      matches: [
        fx("up", "upcoming", "2026-11-14T14:00:00Z", "2026-11-14T11:00:00Z"),
        // delayed 12:00 -> 12:20 after the T-24h record, rechecked 1 min ago
        fx("slip", "postponed", "2026-11-14T12:20:00Z", "2026-11-14T12:09:00Z"),
        fx("stale", "postponed", "2026-11-14T15:00:00Z", "2026-11-14T10:00:00Z"),
        fx("done", "finished", "2026-11-14T13:00:00Z", "2026-11-14T12:09:00Z"),
      ],
      shadow_forecasts: [
        ...pair("up", "2026-11-14T14:00:00Z", "2026-11-13T14:00:00Z"),
        ...pair("slip", "2026-11-14T12:00:00Z", "2026-11-13T12:00:00Z"),
      ],
    });
    expect(await loadShadowCoverage(db, NOW, "champ", "chal")).toEqual({
      eligible: 2, paired: 2, partial: 0, missing: 0, missingWithin30Min: 0, truncated: false,
    });
  });
  it("a failed read is null (no coverage figure), never zero", async () => {
    const broken = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "in", "eq", "not", "gt", "lte", "order", "limit"]) q[k] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "57014" } }).then(ok); return q; } };
    expect(await loadShadowCoverage(broken, NOW, "champ", "chal")).toBeNull();
  });
});
