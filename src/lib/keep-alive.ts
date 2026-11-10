/**
 * A request handler is cancelled when its client goes away (closed tab, aborted fetch). Work
 * that must finish anyway (it holds a `running` log row) is also handed to the Worker's
 * `waitUntil`, which keeps it alive after the disconnect. Found on 2026-11-10: the admin's
 * browser-triggered live refresh left a `running` row that the reaper closed as an error
 * 3 minutes later whenever the tab closed mid-request.
 */
export function surviveDisconnect<T>(work: Promise<T>, waitUntil: ((p: Promise<unknown>) => void) | null | undefined): Promise<T> {
  if (waitUntil) {
    try { waitUntil(work.then(() => undefined, () => undefined)); } catch { /* no Worker context: the request itself keeps the work */ }
  }
  return work;
}
