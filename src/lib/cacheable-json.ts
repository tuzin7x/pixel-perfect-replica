/** Pure: JSON body of a cached server payload, or null when a JSON round trip
 * would change it (non-finite numbers, Map/Set, Date, BigInt). Shared by the
 * dossier table cache and the generic shared cache (`shared-cache.server.ts`). */
export function cacheableJson(value: unknown): string | null {
  let ok = true;
  let body: string | undefined;
  try {
    body = JSON.stringify(value, function (this: unknown, k: string, v: unknown) {
      if (typeof v === "number" && !Number.isFinite(v)) ok = false;
      if (v instanceof Map || v instanceof Set) ok = false;
      // JSON.stringify calls toJSON before the replacer: a Date arrives as a string,
      // so look at the holder to refuse it (it would come back as a string).
      const raw = this && typeof this === "object" ? (this as Record<string, unknown>)[k] : undefined;
      if (raw instanceof Date) ok = false;
      return v;
    });
  } catch {
    return null; // BigInt or a cycle
  }
  return ok && body !== undefined ? body : null;
}

/** UTF-8 size of a JSON body, in bytes. */
export function jsonBytes(body: string): number {
  return new TextEncoder().encode(body).length;
}
