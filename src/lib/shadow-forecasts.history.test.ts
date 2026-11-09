import { describe, expect, it } from "vitest";
import { finishedHistory } from "./shadow-forecasts.server";

const BASE = Date.UTC(2026, 10, 3, 12);
const iso = (n: number) => new Date(n).toISOString();

type Row = { id: string; status: string; scheduled_at: string };

/** Supabase-like keyset read stub: applies eq/lt/lte/gte and the cursor `or`
 * (scheduled_at.lt."X",and(scheduled_at.eq."X",id.lt."Y")) at query time. */
function historyDb(rows: Row[], serverCap = 1000) {
  const pages: Array<{ cursor: string | null; limit: number }> = [];
  const db = {
    from: (table: string) => {
      if (table !== "matches") throw new Error("Unexpected table");
      const preds: Array<(r: Row) => boolean> = [];
      const orders: Array<{ key: "id" | "scheduled_at"; ascending: boolean }> = [];
      let cursor: string | null = null;
      const query: any = {
        select: (_cols: string) => query,
        eq: (key: "status", value: string) => { preds.push(r => r[key] === value); return query; },
        lt: (key: "scheduled_at", value: string) => { preds.push(r => r[key] < value); return query; },
        lte: (key: "scheduled_at", value: string) => { preds.push(r => r[key] <= value); return query; },
        gte: (key: "scheduled_at", value: string) => { preds.push(r => r[key] >= value); return query; },
        or: (expr: string) => {
          cursor = expr;
          const m = /^scheduled_at\.(lt|gt)\."([^"]+)",and\(scheduled_at\.eq\."[^"]+",id\.(lt|gt)\."([^"]+)"\)$/.exec(expr);
          if (!m) throw new Error("Unexpected cursor filter: " + expr);
          const op = m[1], at = m[2]!, id = m[4]!;
          preds.push(op === "lt"
            ? r => r.scheduled_at < at || (r.scheduled_at === at && r.id < id)
            : r => r.scheduled_at > at || (r.scheduled_at === at && r.id > id));
          return query;
        },
        order: (key: "id" | "scheduled_at", options: { ascending: boolean }) => {
          orders.push({ key, ascending: options.ascending }); return query;
        },
        range: () => { throw new Error("offset paging must not be used"); },
        limit: (n: number) => {
          pages.push({ cursor, limit: n });
          const filtered = rows.filter(r => preds.every(p => p(r))).sort((a, b) => {
            for (const o of orders) {
              const cmp = a[o.key].localeCompare(b[o.key]);
              if (cmp) return o.ascending ? cmp : -cmp;
            }
            return 0;
          });
          return Promise.resolve({ data: filtered.slice(0, Math.min(n, serverCap)), error: null });
        },
      };
      return query;
    },
  };
  return { db, pages };
}

describe("V5 prospective training history freshness", () => {
  it("selects newest rows under the cap and restores chronological order", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`, status: "finished", scheduled_at: iso(BASE - (8 - i) * 3_600_000),
    }));
    rows.push({ id: "future", status: "finished", scheduled_at: iso(BASE + 3600_000) });
    rows.push({ id: "live", status: "live", scheduled_at: iso(BASE - 3600_000) });
    const { db, pages } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 4, 2);
    expect(picked.map(x => x.id)).toEqual(["m4", "m5", "m6", "m7"]);
    expect(pages.map(p => p.limit)).toEqual([2, 2]);
    expect(pages[0]!.cursor).toBeNull();
  });
  it("paginates timestamp ties deterministically using id as tiebreaker", async () => {
    const at = iso(BASE - 3600_000);
    const rows = ["c", "a", "e", "b", "d"].map(id => ({ id, status: "finished", scheduled_at: at }));
    const { db } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 3, 2);
    expect(picked.map(x => x.id)).toEqual(["c", "d", "e"]);
  });
  it("returns every row exactly once across many tied pages", async () => {
    const rows = Array.from({ length: 23 }, (_, i) => ({
      id: `m${String(i).padStart(2, "0")}`, status: "finished", scheduled_at: iso(BASE - (1 + (i % 3)) * 3600_000),
    }));
    const { db } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 1000, 4);
    expect(picked).toHaveLength(23);
    expect(new Set(picked.map(x => x.id)).size).toBe(23);
  });
  it("rejects invalid bounds instead of reading with an unbounded query", async () => {
    const { db } = historyDb([]);
    await expect(finishedHistory(db, "not-a-date")).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 0)).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 20_000, 1001)).rejects.toThrow("Configuração inválida");
  });
  it("continues from the last returned row when the server caps pages below the requested size", async () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `m${i}`, status: "finished", scheduled_at: iso(BASE - (250 - i) * 3600_000) }));
    const { db, pages } = historyDb(rows, 100);
    const picked = await finishedHistory(db, iso(BASE), 240, 1000);
    expect(picked).toHaveLength(240);
    expect(picked.map(x => x.id)).toEqual(rows.slice(10).map(r => r.id));
    expect(pages.map(p => p.limit)).toEqual([240, 140, 40]);
  });
});
