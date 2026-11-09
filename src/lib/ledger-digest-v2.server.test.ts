import { describe, expect, it } from "vitest";
import { publicChains, publicLedgerDayText, sealLedgerDays, sealPickDaysV2 } from "./ledger-digest.server";
import { dayTextV2, LEDGER_V2_GENESIS, LEDGER_V2_START, sealDayV2 } from "./engine/ledger-digest";

type Row = Record<string, any>;
/** Minimal PostgREST-like fake: filters gte/lt/in/eq, order, limit/range, insert. */
function fakeDb(tables: Record<string, Row[] | "missing">) {
  const inserted: Record<string, Row[]> = {};
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let orders: [string, boolean][] = [];
    let lim: [number, number] | null = null;
    const run = () => {
      const t = tables[table];
      if (t === "missing") return { data: null, error: { code: "PGRST205", message: "missing" } };
      let rows = [...(t ?? []), ...(inserted[table] ?? [])].filter((r) => filters.every((f) => f(r)));
      for (const [k, asc] of [...orders].reverse()) rows = rows.sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (asc ? 1 : -1));
      if (lim) rows = rows.slice(lim[0], lim[1] + 1);
      return { data: rows, error: null };
    };
    const q: any = {
      select: () => q,
      gte: (k: string, v: string) => (filters.push((r) => r[k] >= v), q),
      lt: (k: string, v: string) => (filters.push((r) => r[k] < v), q),
      in: (k: string, v: string[]) => (filters.push((r) => v.includes(r[k])), q),
      order: (k: string, o?: { ascending?: boolean }) => (orders.push([k, o?.ascending !== false]), q),
      limit: (n: number) => ((lim = [0, n - 1]), q),
      range: (a: number, b: number) => ((lim = [a, b]), q),
      insert: async (row: Row) => {
        if (tables[table] === "missing") return { error: { code: "PGRST205", message: "missing" } };
        (inserted[table] ??= []).push(row);
        return { error: null };
      },
      then: (ok: any, ko: any) => Promise.resolve(run()).then(ok, ko),
    };
    return q;
  };
  return { db: { from }, inserted };
}

const op = (id: string, recorded: string, inputs: unknown) => ({ id, match_id: "m", team1_id: "a", team2_id: "b", picked_team_id: "a",
  kind: "recorded_model", basis: "model", scheduled_at: "2026-11-10T12:00:00.000Z", recorded_at: recorded, inputs });
const NOW = Date.parse("2026-11-11T06:00:00Z"); // sealable until 2026-11-09

describe("sealPickDaysV2", () => {
  it("returns v2_pendente while migration 0112 is not applied, without breaking the v1 chains", async () => {
    const { db } = fakeDb({ ledger_digests_v2: "missing", ledger_digests: [], ledger_outcome_digests: [], pregame_opinions: [] });
    expect(await sealPickDaysV2(db, NOW)).toBe("v2_pendente");
    expect(await sealLedgerDays(db, NOW)).toMatch(/\/v2_pendente$/);
    expect((await publicChains(db)).picksV2).toEqual([]);
  });
  it("starts at LEDGER_V2_START with its own genesis and chains day by day", async () => {
    const ops = [op("1", "2026-11-07T10:00:00.000Z", { probability1: 0.6 }), op("2", "2026-11-08T10:00:00.000Z", { probability1: 0.7, b: 1 }),
      op("3", "2026-11-09T10:00:00.000Z", { probability1: 0.55 })];
    const { db, inserted } = fakeDb({ ledger_digests_v2: [], pregame_opinions: ops });
    expect(await sealPickDaysV2(db, NOW)).toBe("2");
    const v2 = inserted.ledger_digests_v2!;
    expect(v2.map((r) => r.day)).toEqual([LEDGER_V2_START, "2026-11-09"]);
    const first = await sealDayV2(LEDGER_V2_START, [ops[1]!], null);
    expect(v2[0]).toMatchObject({ opinions_count: 1, prev_chain: LEDGER_V2_GENESIS, digest: first.digest, chain: first.chain });
    expect(v2[1]!.prev_chain).toBe(first.chain);
    // Nothing more to seal on the next run.
    expect(await sealPickDaysV2(db, NOW)).toBe("0");
  });
  it("public v2 text matches the sealed digest and is refused before the v2 start", async () => {
    const ops = [op("2", "2026-11-08T10:00:00.000Z", { z: 1, probability1: 0.7 })];
    const { db } = fakeDb({ pregame_opinions: ops });
    expect(await publicLedgerDayText(db, "2026-11-08", NOW, 2)).toBe(await dayTextV2(ops));
    expect(await publicLedgerDayText(db, "2026-11-07", NOW, 2)).toBeNull();
    expect(await publicLedgerDayText(db, "2026-11-10", NOW, 2)).toBeNull(); // not sealable yet
  });
});
