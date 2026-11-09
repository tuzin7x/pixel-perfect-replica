/**
 * Provenance columns added by migration 0150 (source_id / source_url /
 * fetched_at on entity tables). Writers send them from now on; until the
 * migration is applied PostgREST answers PGRST204 ("Could not find the 'x'
 * column ... in the schema cache") or Postgres 42703, and the same write is
 * retried once without those columns, so no collector stops while the
 * migration is pending (same pattern as `void-audit.server.ts`). Any other
 * error is returned untouched.
 */
type WriteError = { code?: string; message?: string } | null | undefined;
type WriteResult = { error?: { code?: string; message?: string } | null };

export function missingColumnError(error: WriteError, cols: readonly string[]): boolean {
  if (!error || (error.code !== "PGRST204" && error.code !== "42703")) return false;
  const msg = String(error.message ?? "");
  return !msg || cols.some((c) => msg.includes(c));
}

/** Same rows without `cols` (typed as T: the new columns are optional on insert). */
export function withoutColumns<T extends object>(rows: readonly T[], cols: readonly string[]): T[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !cols.includes(k))) as T);
}

export async function writeWithNewColumns<T extends object, R extends WriteResult>(rows: readonly T[], cols: readonly string[],
  run: (rows: T[]) => PromiseLike<R>): Promise<R> {
  const first = await run([...rows]);
  return missingColumnError(first.error, cols) ? await run(withoutColumns(rows, cols)) : first;
}
