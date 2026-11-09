/**
 * Keyset (cursor) pagination over `matches` ordered by (scheduled_at, id).
 *
 * OFFSET paging re-reads every skipped row: page 20 of the finished history
 * scanned 20 000 rows to return 1 000 (12,9 s on the pico instance, 2026-11-09).
 * The cursor makes each page cost only its own rows, with the SAME result set
 * and order as the old (scheduled_at, id) offset loop.
 *
 * `q()` must return a fresh, already filtered/selected builder WITHOUT order,
 * range or limit, and the selected columns must include `scheduled_at` and `id`.
 * Rows with a null `scheduled_at` cannot be paged and must be filtered out by q().
 */
type Cursor = { at: string; id: string };

export type KickoffPageOptions = {
  ascending: boolean;
  max: number;
  pageSize?: number;
  /** Called before each request and after each page (e.g. a read budget). */
  check?: () => void;
};

/** PostgREST `or` value quoting: timestamps contain ':' and '+'. */
const quote = (v: string) => `"${v.replace(/"/g, "")}"`;

export function applyKickoffCursor(builder: any, cursor: Cursor | null, ascending: boolean): any {
  if (!cursor) return builder;
  const at = quote(cursor.at), id = quote(cursor.id);
  // The range bound gives Postgres an index condition (scan starts at the
  // cursor); the `or` resolves ties on the same kickoff by id.
  return ascending
    ? builder.gte("scheduled_at", cursor.at).or(`scheduled_at.gt.${at},and(scheduled_at.eq.${at},id.gt.${id})`)
    : builder.lte("scheduled_at", cursor.at).or(`scheduled_at.lt.${at},and(scheduled_at.eq.${at},id.lt.${id})`);
}

export async function pageByKickoff(q: () => any, opts: KickoffPageOptions): Promise<any[]> {
  const { ascending, max } = opts;
  const pageSize = opts.pageSize ?? 1000;
  const out: any[] = [];
  let cursor: Cursor | null = null;
  while (out.length < max) {
    opts.check?.();
    const take = Math.min(pageSize, max - out.length);
    const { data, error } = await applyKickoffCursor(q(), cursor, ascending)
      .order("scheduled_at", { ascending }).order("id", { ascending })
      .limit(take);
    if (error) throw error;
    opts.check?.();
    const rows = (data ?? []) as any[];
    out.push(...rows);
    // A server row cap below `take` is fine: the cursor continues from the
    // last row actually returned. An empty page ends the read.
    if (!rows.length) break;
    const last = rows[rows.length - 1];
    if (typeof last?.scheduled_at !== "string" || typeof last?.id !== "string")
      throw new Error("Paginação por horário exige scheduled_at e id em cada linha.");
    cursor = { at: last.scheduled_at, id: last.id };
  }
  return out;
}

/**
 * Same keyset as `pageByKickoff`, on any non-null timestamp column plus `id`
 * (e.g. `liquipedia_map_results.played_at`). Same rows and order as an OFFSET
 * loop ordered by (column, id). `q()` must exclude null values of `column`.
 */
export async function pageByColumn(q: () => any, opts: KickoffPageOptions & { column: string }): Promise<any[]> {
  const { ascending, max, column } = opts;
  const pageSize = opts.pageSize ?? 1000;
  const out: any[] = [];
  let cursor: Cursor | null = null;
  while (out.length < max) {
    opts.check?.();
    const take = Math.min(pageSize, max - out.length);
    let b = q();
    if (cursor) {
      const at = quote(cursor.at), id = quote(cursor.id);
      b = ascending
        ? b.gte(column, cursor.at).or(`${column}.gt.${at},and(${column}.eq.${at},id.gt.${id})`)
        : b.lte(column, cursor.at).or(`${column}.lt.${at},and(${column}.eq.${at},id.lt.${id})`);
    }
    const { data, error } = await b.order(column, { ascending }).order("id", { ascending }).limit(take);
    if (error) throw error;
    opts.check?.();
    const rows = (data ?? []) as any[];
    out.push(...rows);
    if (!rows.length) break;
    const last = rows[rows.length - 1];
    if (typeof last?.[column] !== "string" || typeof last?.id !== "string")
      throw new Error(`Paginação por ${column} exige ${column} e id em cada linha.`);
    cursor = { at: last[column], id: last.id };
  }
  return out;
}
