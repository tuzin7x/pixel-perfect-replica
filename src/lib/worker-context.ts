import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request access to the Worker execution context so a handler can reply
 * fast and finish work with waitUntil (the managed scheduler gives up after
 * ~5s and the request would otherwise be cancelled). Undefined in local dev.
 */
type WaitUntilCtx = { waitUntil: (p: Promise<unknown>) => void };
const store = new AsyncLocalStorage<WaitUntilCtx | undefined>();

export function runWithWorkerContext<T>(ctx: unknown, fn: () => T): T {
  const c = ctx && typeof (ctx as WaitUntilCtx).waitUntil === "function" ? (ctx as WaitUntilCtx) : undefined;
  return store.run(c, fn);
}

export function currentWaitUntil(): WaitUntilCtx["waitUntil"] | null {
  const c = store.getStore();
  return c ? (p) => c.waitUntil(p) : null;
}
