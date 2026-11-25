/**
 * Read every row (owner 2026-11-24, "tire todos os limites, de uma forma que não quebre"): the database API returns at
 * most 1 000 rows per request, so a single `.limit(10_000)` silently stopped at 1 000. This pages with `.range` until
 * the last page, with a very high safety ceiling only against a runaway loop (never reached by real data).
 */
export const PAGE_ROWS = 1000;
export const SAFETY_CEILING = 500_000;

export async function fetchAllRows<T = any>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  ceiling = SAFETY_CEILING,
): Promise<{ data: T[]; error: { message: string } | null; truncated: boolean }> {
  const out: T[] = [];
  for (let from = 0; from < ceiling; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) return { data: out, error, truncated: false };
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE_ROWS) return { data: out, error: null, truncated: false };
  }
  return { data: out, error: null, truncated: true };
}
