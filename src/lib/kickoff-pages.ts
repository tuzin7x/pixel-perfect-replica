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
 * First kickoff of the finished-history reads that replay the whole record (ML dataset, pick-policy
 * backtest): one year of warm-up before the scored era (`SCORED_FROM` 2024-08-07 in
 * ml/cs2ml/pipeline.py), about the CS2 release. Fixed, so the old-history backfill (from 2026-11-02,
 * going back in time) can no longer change what these reads contain.
 */
export const FINISHED_HISTORY_SINCE = "2023-08-07T00:00:00Z";
/** Hard bound of those reads: reaching it is an error, never a silently shorter history. */
export const FINISHED_HISTORY_MAX = 120_000;

/**
 * Every row of an ascending keyset read, or an error: a history read is never silently shorter.
 * Incident 2026-11-14: the ML dataset read the finished history ascending with `max: 40 000`, so once
 * the backfill took the table past 40 000 finished rows (2026-11-11) it kept the OLDEST rows and
 * dropped the newest. By 2026-11-14 every result after 2026-05-22 was missing and the ML forecasts
 * were computed with form and rest days months old.
 */
export async function pageAllByKickoff(q: () => any, max: number, pageSize?: number): Promise<any[]> {
  if (!Number.isInteger(max) || max < 1) throw new Error("Limite inválido da leitura do histórico.");
  const rows = await pageByKickoff(q, { ascending: true, max: max + 1, ...(pageSize ? { pageSize } : {}) });
  if (rows.length > max) throw new Error(`Histórico acima do limite de leitura (${max} linhas): a leitura não é cortada em silêncio.`);
  return rows;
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
