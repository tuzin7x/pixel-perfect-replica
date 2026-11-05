import { describe, expect, it } from "vitest";
import { finishedHistory } from "./shadow-forecasts.server";

const BASE = Date.UTC(2026, 10, 3, 12);
const iso = (n: number) => new Date(n).toISOString();

/** Supabase-like paged read stub; it enforces the order/filter at query time. */
function historyDb(rows: Array<{ id: string; status: string; scheduled_at: string }>,serverCap=1000) {
  const pages: Array<[number, number]> = [];
  const db = {
    from: (table: string) => {
      if (table !== "matches") throw new Error("Unexpected table");
      let status = "", before = "", orders: Array<{ key: string; ascending: boolean }> = [];
      const query = {
        select: (_cols: string) => query,
        eq: (key: string, value: string) => { if (key === "status") status = value; return query; },
        lt: (key: string, value: string) => { if (key === "scheduled_at") before = value; return query; },
        order: (key: string, options: { ascending: boolean }) => {
          orders.push({ key, ascending: options.ascending }); return query;
        },
        range: (from: number, to: number) => {
          pages.push([from, to]);
          const filtered = rows
            .filter(r => r.status === status && r.scheduled_at < before)
            .sort((a, b) => {
              for (const o of orders) {
                const cmp = String(a[o.key as "id" | "scheduled_at"]).localeCompare(String(b[o.key as "id" | "scheduled_at"]));
                if (cmp) return o.ascending ? cmp : -cmp;
              }
              return 0;
            });
          return Promise.resolve({ data: filtered.slice(from, to + 1).slice(0,serverCap), error: null });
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
    expect(pages).toEqual([[0, 1], [2, 3]]);
  });
  it("paginates timestamp ties deterministically using id as tiebreaker", async () => {
    const at = iso(BASE - 3600_000);
    const rows = ["c", "a", "e", "b", "d"].map(id => ({ id, status: "finished", scheduled_at: at }));
    const { db } = historyDb(rows);
    const picked = await finishedHistory(db, iso(BASE), 3, 2);
    expect(picked.map(x => x.id)).toEqual(["c", "d", "e"]);
  });
  it("rejects invalid bounds instead of reading with an unbounded query", async () => {
    const { db } = historyDb([]);
    await expect(finishedHistory(db, "not-a-date")).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 0)).rejects.toThrow("Configuração inválida");
    await expect(finishedHistory(db, iso(BASE), 20_000, 1001)).rejects.toThrow("Configuração inválida");
  });
  it("continues from actual returned count when the server caps pages below the requested size", async () => {
    const rows=Array.from({length:250},(_,i)=>({id:`m${i}`,status:"finished",scheduled_at:iso(BASE-(250-i)*3600_000)}));
    const {db,pages}=historyDb(rows,100);
    expect(await finishedHistory(db,iso(BASE),240,1000)).toHaveLength(240);
    expect(pages).toEqual([[0,239],[100,239],[200,239]]);
  });
});
