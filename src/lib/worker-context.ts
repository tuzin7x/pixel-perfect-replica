import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request access to the Worker execution context so a handler can reply
 * fast and finish work with waitUntil (the managed scheduler gives up after
 * ~5s and the request would otherwise be cancelled). Undefined in local dev.
 *
 * In production the build wraps the Worker with Nitro, which calls our
 * server entry as fetch(request) WITHOUT env/ctx; it attaches the Cloudflare
 * context to the request instead (request.runtime.cloudflare.context and
 * request.waitUntil). Relying only on the ctx argument made every scheduled
 * run execute inline and get cancelled at ~5s, leaving finished games stuck.
 */
type WaitUntilCtx = { waitUntil: (p: Promise<unknown>) => void };
const store = new AsyncLocalStorage<WaitUntilCtx | undefined>();

const asCtx = (c: unknown): WaitUntilCtx | undefined =>
  c && typeof (c as WaitUntilCtx).waitUntil === "function" ? (c as WaitUntilCtx) : undefined;

/** Cloudflare context from the explicit ctx argument or the Nitro-augmented request. */
export function workerContextFrom(ctx: unknown, request?: unknown): WaitUntilCtx | undefined {
  const direct = asCtx(ctx);
  if (direct) return direct;
  const req = request as {
    runtime?: { cloudflare?: { context?: unknown } };
    waitUntil?: unknown;
  } | null | undefined;
  const fromRuntime = asCtx(req?.runtime?.cloudflare?.context);
  if (fromRuntime) return fromRuntime;
  if (req && typeof req.waitUntil === "function") {
    const fn = req.waitUntil as (p: Promise<unknown>) => void;
    return { waitUntil: (p) => fn.call(req, p) };
  }
  return undefined;
}

export function runWithWorkerContext<T>(ctx: unknown, fn: () => T, request?: unknown): T {
  return store.run(workerContextFrom(ctx, request), fn);
}

export function currentWaitUntil(request?: unknown): WaitUntilCtx["waitUntil"] | null {
  const c = store.getStore() ?? workerContextFrom(undefined, request);
  return c ? (p) => c.waitUntil(p) : null;
}
