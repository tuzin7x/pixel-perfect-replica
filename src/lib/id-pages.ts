/**
 * Keyset pagination on the primary key `id` (ascending). Same rows and the
 * same order as the old `.order("id").range(from, from + 999)` OFFSET loops,
 * but each page reads only its own rows: with OFFSET, page k re-read the k
 * previous pages (perf incident 2026-11-09).
 *
 * `q()` must return a fresh, already filtered/selected builder WITHOUT order,
 * range or limit, and the selected columns must include `id`.
 * Like the old loops, reading stops at `max` rows (callers that need to know
 * whether the cap was hit compare the length with `max`).
 */
export async function pageById(q: () => any, opts: { max: number; pageSize?: number; check?: () => void }): Promise<any[]> {
  const pageSize = opts.pageSize ?? 1000;
  const out: any[] = [];
  let last: string | null = null;
  while (out.length < opts.max) {
    opts.check?.();
    const take = Math.min(pageSize, opts.max - out.length);
    let b = q();
    if (last !== null) b = b.gt("id", last);
    const { data, error } = await b.order("id", { ascending: true }).limit(take);
    if (error) throw error;
    const rows = (data ?? []) as any[];
    out.push(...rows);
    if (!rows.length || rows.length < take) break;
    const id = rows[rows.length - 1]?.id;
    if (typeof id !== "string" && typeof id !== "number") throw new Error("Paginação por id exige a coluna id.");
    last = String(id);
  }
  return out;
}
