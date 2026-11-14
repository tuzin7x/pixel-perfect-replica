/**
 * Review 2026-11-14: the admin coverage QUERY must read confirmed reschedules (status `postponed` plus
 * `fetched_at`) and the record time of each row (`created_at`, drift rule R16). The mock applies the
 * filters and the column list, so dropping any of them reads other rows and this test fails (same idea
 * as ml-dataset-reschedule.test.ts). Reading only `upcoming` is what hid the tier-S gap (audit Z0).
 */
import { describe, expect, it } from "vitest";
import { loadShadowCoverage } from "./shadow-coverage.server";

type Row = Record<string, unknown>;
/** `failing`: tables whose read returns a PostgREST error (third review round: the batch path). */
function fakeDb(tables: Record<string, Row[]>, failing: string[] = []) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let cols: string[] | null = null;
      let max = Infinity;
      const sorts: [string, boolean][] = [];
      const ts = (v: unknown) => (typeof v === "string" ? Date.parse(v) : NaN);
      const q = {
        select(c: string) { cols = c.split(",").map(x => x.trim()); return q; },
        in(k: string, v: unknown[]) { rows = rows.filter(r => v.includes(r[k])); return q; },
        eq(k: string, v: unknown) { rows = rows.filter(r => r[k] === v); return q; },
        not(k: string, op: string, v: unknown) { if (op === "is" && v === null) rows = rows.filter(r => r[k] != null); return q; },
        gt(k: string, v: string) { rows = rows.filter(r => ts(r[k]) > Date.parse(v)); return q; },
        lte(k: string, v: string) { rows = rows.filter(r => ts(r[k]) <= Date.parse(v)); return q; },
        // Applied, so the preview keeps the NEAREST fixtures (third review round: a no-op hid a reversed order).
        order(k: string, o?: { ascending?: boolean }) { sorts.push([k, o?.ascending !== false]); return q; },
        limit(n: number) { max = n; return q; },
        then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) {
          if (failing.includes(table)) return Promise.resolve({ data: null, error: { code: "57014" } }).then(ok, ko);
          const sorted = [...rows].sort((x, y) => {
            for (const [k, asc] of sorts) { const a = String(x[k]), b = String(y[k]); if (a !== b) return (a < b ? -1 : 1) * (asc ? 1 : -1); }
            return 0;
          });
          const data = sorted.slice(0, max).map(r => (cols ? Object.fromEntries(cols.map(c => [c, r[c]])) : r));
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
  it("a failed batch of shadow_forecasts is null too, even when the fixtures were read", async () => {
    const db = fakeDb({ matches: [fx("up", "upcoming", "2026-11-14T14:00:00Z", "2026-11-14T11:00:00Z")] }, ["shadow_forecasts"]);
    expect(await loadShadowCoverage(db, NOW, "champ", "chal")).toBeNull();
  });
  it("past 300 eligible fixtures the preview keeps the NEAREST ones and says it is capped", async () => {
    const at = (i: number) => new Date(NOW + (20 + 4 * i) * 60_000).toISOString();
    const many = (n: number) => Array.from({ length: n }, (_, i) => fx("f" + String(i).padStart(3, "0"), "upcoming", at(i), "2026-11-14T11:00:00Z")).reverse();
    // every fixture paired but the first one, 20 min from now
    const rows = (n: number) => Array.from({ length: n - 1 }, (_, i) => pair("f" + String(i + 1).padStart(3, "0"), at(i + 1), "2026-11-13T00:00:00Z")).flat();
    expect(await loadShadowCoverage(fakeDb({ matches: many(301), shadow_forecasts: rows(301) }), NOW, "champ", "chal")).toEqual({
      eligible: 300, paired: 299, partial: 0, missing: 1, missingWithin30Min: 1, truncated: true,
    });
    expect((await loadShadowCoverage(fakeDb({ matches: many(300), shadow_forecasts: rows(300) }), NOW, "champ", "chal"))!.truncated).toBe(false);
  });
});
