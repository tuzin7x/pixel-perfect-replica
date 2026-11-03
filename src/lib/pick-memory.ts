/**
 * Keeps the last pre-game reading per fixture across refetches, so a
 * transient gap (query key change, slow request, one failed batch) never
 * blanks a pick that was already shown. Only ids still requested are kept;
 * a fresh answer always wins. Never invents an entry that was not received.
 */
export function mergePickMemory<T>(
  previous: Readonly<Record<string, T>>,
  next: Readonly<Record<string, T>> | undefined,
  requestedIds: readonly string[],
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const id of requestedIds) {
    const fresh = next?.[id];
    if (fresh !== undefined) out[id] = fresh;
    else if (previous[id] !== undefined) out[id] = previous[id]!;
  }
  return out;
}
