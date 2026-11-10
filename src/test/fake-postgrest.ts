/**
 * Minimal in-memory stand-in for the supabase-js query builder, for tests of
 * read paths (filters, keyset cursors, order, limit, range). It counts every
 * executed request per table so tests can assert how many reads happened.
 * Values are compared as timestamps when both sides parse as ISO dates.
 */
type Row = Record<string, any>;
type Pred = (r: Row) => boolean;

const cmp = (a: any, b: any): number => {
  const ta = typeof a === "string" && /^\d{4}-\d{2}-\d{2}T/.test(a) ? Date.parse(a) : NaN;
  const tb = typeof b === "string" && /^\d{4}-\d{2}-\d{2}T/.test(b) ? Date.parse(b) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
};
const unq = (v: string) => v.replace(/^"|"$/g, "");

function orPredicate(expr: string): Pred {
  // `col.gt."X",and(col.eq."X",id.gt."Y")` (the keyset cursors of kickoff-pages / id-pages)
  const m = expr.match(/^(\w+)\.(gt|lt)\.("[^"]*"|[^,]*),and\((\w+)\.eq\.("[^"]*"|[^,]*),(\w+)\.(gt|lt)\.("[^"]*"|[^)]*)\)$/);
  if (!m) throw new Error("fake-postgrest: unsupported or(): " + expr);
  const [, c1, op1, v1, c2, v2, c3, op3, v3] = m;
  const test = (x: any, op: string, v: string) => (op === "gt" ? cmp(x, unq(v)) > 0 : cmp(x, unq(v)) < 0);
  return (r) => test(r[c1!], op1!, v1!) || (cmp(r[c2!], unq(v2!)) === 0 && test(r[c3!], op3!, v3!));
}

export function fakeDb(tables: Record<string, Row[]>) {
  const calls: Record<string, number> = {};
  const from = (table: string) => {
    const preds: Pred[] = [];
    const orders: { col: string; asc: boolean }[] = [];
    let lim: number | null = null, off = 0, cols: string | null = null, head = false, count = false, single = false;
    const run = () => {
      calls[table] = (calls[table] ?? 0) + 1;
      let rows = (tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
      const total = rows.length;
      if (orders.length) rows = rows.slice().sort((a, b) => {
        for (const o of orders) { const c = cmp(a[o.col], b[o.col]); if (c) return o.asc ? c : -c; }
        return 0;
      });
      rows = rows.slice(off, lim === null ? undefined : off + lim);
      if (cols && cols !== "*") {
        // Embeds (`team:teams(name)`) are kept as the pre-joined object stored under the alias.
        // An aliased column (`p1:inputs->p1`) is likewise the value stored under the alias, and a
        // `*` next to embeds keeps every stored column.
        const keys = cols.split(/,(?![^(]*\))/).map((k) => k.trim()).map((k) => (k.includes("(") || k.includes(":") ? k.split(/[:(]/)[0]! : k));
        rows = keys.includes("*") ? rows
          : rows.map((r) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]])) as Row);
      }
      if (head) return { data: null, error: null, count: count ? total : null };
      return { data: single ? rows[0] ?? null : rows, error: null, count: count ? total : null };
    };
    const b: any = {
      select: (c?: string, o?: { count?: string; head?: boolean }) => { cols = c ?? "*"; head = !!o?.head; count = !!o?.count; return b; },
      eq: (c: string, v: any) => { preds.push((r) => cmp(r[c], v) === 0); return b; },
      neq: (c: string, v: any) => { preds.push((r) => cmp(r[c], v) !== 0); return b; },
      gt: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) > 0); return b; },
      gte: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) >= 0); return b; },
      lt: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) < 0); return b; },
      lte: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) <= 0); return b; },
      in: (c: string, vs: any[]) => { preds.push((r) => vs.includes(r[c])); return b; },
      not: (c: string, _op: string, _v: any) => { preds.push((r) => r[c] != null); return b; },
      or: (expr: string) => { preds.push(orPredicate(expr)); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { orders.push({ col: c, asc: o?.ascending !== false }); return b; },
      limit: (n: number) => { lim = n; return b; },
      range: (a: number, z: number) => { off = a; lim = z - a + 1; return b; },
      abortSignal: () => b,
      maybeSingle: () => { single = true; return b; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return b;
  };
  return { db: { from } as any, calls };
}
