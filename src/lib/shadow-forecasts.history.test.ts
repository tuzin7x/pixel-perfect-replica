import { describe, expect, it } from "vitest";
import { finishedHistory } from "./shadow-forecasts.server";

const BASE = Date.UTC(2026, 10, 3, 12);
const iso = (n: number) => new Date(n).toISOString();
type Row = { id: string; status: string; scheduled_at: string };
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Supabase-like keyset read stub. It applies every filter at query time,
 * including the PostgREST `or` tree the cursor sends, and may cap pages
 * below the requested size like the hosted API. */
function historyDb(rows: Row[], serverCap = 1000) {
  const calls: Array<{ limit: number; after: { at: string; id: string } | null }> = [];
  const db = {
    from: (table: string) => {
      if (table !== "matches") throw new Error("Unexpected table");
      const preds: Array<(r: Row) => boolean> = [];
      const orders: Array<{ key: "id" | "scheduled_at"; ascending: boolean }> = [];
      let after: { at: string; id: string } | null = null;
      const query = {
        select: (_cols: string) => query,
        eq: (key: "status", value: string) => { preds.push(r => r[key] === value); return query; },
        lt: (key: "scheduled_at", value: string) => { preds.push(r => cmp(r[key], value) < 0); return query; },
        lte: (key: "scheduled_at", value: string) => { preds.push(r => cmp(r[key], value) <= 0); return query; },
        or: (expr: string) => {
          const m = /^scheduled_at\.lt\.("[^"]*"),and\(scheduled_at\.eq\.("[^"]*"),id\.lt\.("[^"]*")\)$/.exec(expr);
          if (!m) throw new Error("Unexpected or filter: " + expr);
          const [lt, eq, id] = [JSON.parse(m[1]!), JSON.parse(m[2]!), JSON.parse(m[3]!)] as string[];
          after = { at: eq!, id: id! };
          preds.push(r => cmp(r.scheduled_at, lt!) < 0 || (r.scheduled_at === eq && cmp(r.id, id!) < 0));
          return query;
        },
        order: (key: "id" | "scheduled_at", options: { ascending: boolean }) => {
          orders.push({ key, ascending: options.ascending }); return query;
        },
        range: () => { throw new Error("offset pagination is not expected"); },
        limit: (n: number) => {
          calls.push({ limit: n, after });
          const filtered = rows.filter(r => preds.every(p => p(r))).sort((a, b) => {
            for (const o of orders) {
              const c = cmp(a[o.key], b[o.key]);
              if (c) return o.ascending ? c : -c;
            }
            return 0;
          });
          return Promise.resolve({ data: filtered.slice(0, Math.min(n, serverCap)), error: null });
        },
      };
      return query;
    },
  };
  return { db, calls };
}

/** Reference result: the newest `max` qualifying rows in chronological order. */
function expected(rows: Row[], before: string, max: number) {
  return rows.filter(r => r.status === "finished" && r.scheduled_at < before)
    .sort((a, b) => -(cmp(a.scheduled_at, b.scheduled_at) || cmp(a.id, b.id)))
    .slice(0, max).reverse().map(r => r.id);
}

describe("V5 prospective training history freshness", () => {
  it("selects newest rows under the cap and restores chronological order", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`, status: "finished", scheduled_at: iso(BASE - (8 - i) * 3_600_000),
    }));
    rows.push({ id: "future", status: "finished", scheduled_at: iso(BASE + 3600_000) });
    rows.push({ id: "live", status: "live", scheduled_at: iso(BASE - 3600_000) });
    const { db, calls } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 4, 2);
    expect(picked.map(x => x.id)).toEqual(["m4", "m5", "m6", "m7"]);
    expect(calls).toEqual([
      { limit: 2, after: null },
      { limit: 2, after: { at: iso(BASE - 2 * 3_600_000), id: "m6" } },
    ]);
  });
  it("paginates timestamp ties deterministically using id as tiebreaker", async () => {
    const at = iso(BASE - 3600_000);
    const rows = ["c", "a", "e", "b", "d"].map(id => ({ id, status: "finished", scheduled_at: at }));
    const { db } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 3, 2);
    expect(picked.map(x => x.id)).toEqual(["c", "d", "e"]);
  });
  it("never skips or repeats rows when kickoff ties straddle page boundaries", async () => {
    // 3 timestamps x 7 fixtures each, plus singles; small pages and server
    // caps force cuts in the middle of every tie group.
    const rows: Row[] = [];
    for (let t = 0; t < 3; t++)
      for (let k = 0; k < 7; k++)
        rows.push({ id: `${String.fromCharCode(97 + ((k * 5) % 7))}-${t}`, status: "finished", scheduled_at: iso(BASE - (t + 1) * 3_600_000) });
    for (let i = 0; i < 5; i++) rows.push({ id: `s${i}`, status: "finished", scheduled_at: iso(BASE - (10 + i) * 3_600_000) });
    rows.push({ id: "zz-live", status: "live", scheduled_at: iso(BASE - 3_600_000) });
    rows.push({ id: "zz-future", status: "finished", scheduled_at: iso(BASE) });
    const cases: Array<[number, number, number]> = [[100, 4, 3], [100, 1, 1000], [11, 4, 3], [21, 7, 1000], [26, 1000, 2], [3, 2, 1]];
    for (const [max, page, cap] of cases) {
      const { db } = historyDb(rows, cap);
      const ids = (await finishedHistory(db, iso(BASE), max, page)).map(x => x.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expected(rows, iso(BASE), max));
    }
    expect(expected(rows, iso(BASE), 100)).toHaveLength(26);
  });
  it("rejects invalid bounds instead of reading with an unbounded query", async () => {
    const { db } = historyDb([]);
    await expect(finishedHistory(db, "not-a-date")).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 0)).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 20_000, 1001)).rejects.toThrow("Configuração inválida");
  });
  it("continues from actual returned count when the server caps pages below the requested size", async () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `m${String(i).padStart(3, "0")}`, status: "finished", scheduled_at: iso(BASE - (250 - i) * 3600_000) }));
    const { db, calls } = historyDb(rows, 100);
    const got = await finishedHistory(db, iso(BASE), 240, 1000);
    expect(got).toHaveLength(240);
    expect(got.map(r => r.id)).toEqual(expected(rows, iso(BASE), 240));
    expect(calls.map(c => c.limit)).toEqual([240, 140, 40]);
  });
});
