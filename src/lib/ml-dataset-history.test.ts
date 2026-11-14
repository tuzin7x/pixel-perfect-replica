import { describe, expect, it } from "vitest";
import { FINISHED_HISTORY_SINCE, pageAllByKickoff } from "./kickoff-pages";
import { mlDataset } from "./ml-platform.server";

type Row = Record<string, any>;
const t = (v: unknown) => Date.parse(String(v));

/** In-memory PostgREST-like builder that APPLIES the filters, order, keyset cursor and limits the
 * history reads use (a no-op fake would pass with the very bug of the incident). */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const order: [string, boolean][] = [];
      let limit = Infinity;
      let range: [number, number] | null = null;
      const cmp = (c: string, v: unknown, f: (a: number, b: number) => boolean) => {
        rows = rows.filter(r => r[c] != null && (Number.isFinite(t(r[c])) && Number.isFinite(t(v)) ? f(t(r[c]), t(v)) : f(r[c] > (v as any) ? 1 : r[c] < (v as any) ? -1 : 0, 0)));
        return b;
      };
      const b: any = {
        select: () => b,
        eq: (c: string, v: unknown) => { rows = rows.filter(r => r[c] === v); return b; },
        in: (c: string, vs: unknown[]) => { rows = rows.filter(r => vs.includes(r[c])); return b; },
        not: (c: string, op: string, v: unknown) => { if (op === "is" && v === null) rows = rows.filter(r => r[c] != null); return b; },
        gt: (c: string, v: unknown) => cmp(c, v, (x, y) => x > y),
        gte: (c: string, v: unknown) => cmp(c, v, (x, y) => x >= y),
        lt: (c: string, v: unknown) => cmp(c, v, (x, y) => x < y),
        lte: (c: string, v: unknown) => cmp(c, v, (x, y) => x <= y),
        // Keyset cursor of kickoff-pages: col.gt."at",and(col.eq."at",id.gt."id") (or lt for descending).
        or: (s: string) => {
          const m = /^(\w+)\.(gt|lt)\."([^"]*)",and\(\1\.eq\."([^"]*)",id\.(gt|lt)\."([^"]*)"\)$/.exec(s);
          if (!m) return b;
          const col = m[1]!, dir = m[2]!, at = m[3]!, id = m[6]!;
          rows = rows.filter(r => dir === "gt"
            ? t(r[col]) > t(at) || (t(r[col]) === t(at) && r.id > id)
            : t(r[col]) < t(at) || (t(r[col]) === t(at) && r.id < id));
          return b;
        },
        order: (c: string, o?: { ascending?: boolean }) => { order.push([c, o?.ascending !== false]); return b; },
        limit: (n: number) => { limit = n; return b; },
        range: (a: number, z: number) => { range = [a, z]; return b; },
        then: (res: (x: unknown) => unknown, rej?: (e: unknown) => unknown) => {
          let out = [...rows];
          if (order.length) out.sort((x, y) => {
            for (const [c, asc] of order) {
              const a = Number.isFinite(t(x[c])) ? t(x[c]) : x[c], z = Number.isFinite(t(y[c])) ? t(y[c]) : y[c];
              if (a !== z) return (a < z ? -1 : 1) * (asc ? 1 : -1);
            }
            return 0;
          });
          out = range ? out.slice(range[0], range[1] + 1) : out.slice(0, limit);
          return Promise.resolve({ data: out, error: null }).then(res, rej);
        },
      };
      return b;
    },
  };
}

const fin = (id: string, at: string): Row =>
  ({ id, status: "finished", scheduled_at: at, format: "BO3", team1_id: "a", team2_id: "b", team1_score: 2, team2_score: 1, tournament: { tier: "a" } });

describe("pageAllByKickoff: a history read is never silently shorter (incident 2026-11-14)", () => {
  const rows = ["2024-01-01", "2024-02-01", "2024-03-01", "2024-03-01", "2024-04-01"].map((d, i) => fin(`m${i}`, `${d}T10:00:00Z`));
  const q = () => fakeDb({ matches: rows }).from("matches").select("*").eq("status", "finished");
  it("returns every row, in (kickoff, id) order, across keyset pages", async () => {
    expect((await pageAllByKickoff(q, 10, 2)).map(r => r.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect((await pageAllByKickoff(q, 5, 2)).map(r => r.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
  });
  it("throws instead of keeping only the oldest rows when the history exceeds the bound", async () => {
    await expect(pageAllByKickoff(q, 4, 2)).rejects.toThrow(/limite de leitura/);
    await expect(pageAllByKickoff(q, 0)).rejects.toThrow(/Limite inválido/);
  });
});

describe("ML dataset reads the whole finished history since the fixed warm-up start (incident 2026-11-14)", () => {
  const now = Date.parse("2026-11-14T12:00:00Z");
  const matches = [
    fin("old-2021", "2021-01-18T19:00:00Z"),          // before FINISHED_HISTORY_SINCE: never read
    fin("w1", "2023-09-01T10:00:00Z"), fin("s1", "2025-01-10T10:00:00Z"),
    fin("s2", "2026-05-22T14:00:00Z"), fin("newest", "2026-11-13T18:00:00Z"),
    { ...fin("up", "2026-11-14T20:00:00Z"), status: "upcoming", team1_score: null, team2_score: null, fetched_at: "2026-11-14T11:00:00Z" },
  ];
  it("keeps the newest finished fixture and drops only what precedes the warm-up start", async () => {
    expect(Date.parse(FINISHED_HISTORY_SINCE)).toBe(Date.parse("2023-08-07T00:00:00Z"));
    const out = await mlDataset(fakeDb({ matches }) as any, now);
    expect(out.finished.map((m: any) => m.id)).toEqual(["w1", "s1", "s2", "newest"]);
  });
  it("fails loudly when the history is larger than the read bound (the old read kept the oldest 40 000)", async () => {
    await expect(mlDataset(fakeDb({ matches }) as any, now, { finishedMax: 3 })).rejects.toThrow(/limite de leitura/);
  });
});
