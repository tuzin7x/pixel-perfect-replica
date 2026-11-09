/**
 * Per-isolate memo with a TTL and in-flight dedupe (DB incident 2026-11-09:
 * the dossier re-read the same windows on every call). Failures are never
 * cached: a rejected load is retried by the next caller.
 *
 * Only for reads that are IDENTICAL for every caller (signed-in-readable
 * tables with `USING (true)` or service-role plumbing), never per-user data.
 * The age is measured from the moment the read STARTED, so a value is at most
 * `ttlMs` behind the database.
 */
export type WorkerMemo<T> = {
  get(load: () => Promise<T>, wallNow?: number): Promise<T>;
  /** Current value, if still fresh. */
  peek(wallNow?: number): T | null;
  reset(): void;
};

const registry = new Set<{ reset(): void }>();

export function workerMemo<T>(ttlMs: number): WorkerMemo<T> {
  let value: { at: number; v: T } | null = null;
  let inflight: Promise<T> | null = null;
  const fresh = (now: number) => !!value && value.at <= now && now - value.at < ttlMs;
  const memo: WorkerMemo<T> = {
    get(load, wallNow = Date.now()) {
      if (fresh(wallNow)) return Promise.resolve(value!.v);
      if (inflight) return inflight;
      const startedAt = wallNow;
      const p = load().then((v) => { value = { at: startedAt, v }; return v; })
        .finally(() => { if (inflight === p) inflight = null; });
      inflight = p;
      return p;
    },
    peek(wallNow = Date.now()) { return fresh(wallNow) ? value!.v : null; },
    reset() { value = null; inflight = null; },
  };
  registry.add(memo);
  return memo;
}

/** Test seam: forget every memo of this isolate. */
export function resetWorkerMemos(): void {
  for (const m of registry) m.reset();
}
