/**
 * Request gate of the Cito webhook (re-audit F12, 2026-11-14). The single limiter used to run BEFORE the
 * signature check, so forged requests used up the budget of the real deliveries. Now two budgets:
 *  - anonymous: failed attempts (malformed or wrong signature, unreadable body) are counted per client IP;
 *    over the limit, that client is refused before its body is read;
 *  - authenticated: the delivery quota is charged only once the signature is valid.
 * Memory is bounded (the oldest client is dropped first) and per isolate, like the limiter it replaces.
 * Pure and client-safe; the route keeps CITO_PRO_ENABLED as its first check (R50).
 */
import { createRateLimiter } from "@/lib/ingestion/faceit-webhook";

export const CITO_INVALID_PER_CLIENT = 30;
export const CITO_DELIVERIES_PER_WINDOW = 600;
export const CITO_GATE_WINDOW_MS = 60_000;
export const CITO_GATE_MAX_CLIENTS = 2_000;

export type CitoGate = {
  /** True when this client already failed too often in the window: answer 429 without reading the body. */
  refused(client: string, now?: number): boolean;
  /** Counts one failed (unauthenticated) attempt of this client. */
  invalid(client: string, now?: number): void;
  /** Charges one authenticated delivery; false = over the quota of the window. */
  delivery(now?: number): boolean;
};

export function createCitoGate(o: { invalidPerClient?: number; deliveries?: number; windowMs?: number; maxClients?: number } = {}): CitoGate {
  const limit = o.invalidPerClient ?? CITO_INVALID_PER_CLIENT;
  const windowMs = o.windowMs ?? CITO_GATE_WINDOW_MS;
  const maxClients = o.maxClients ?? CITO_GATE_MAX_CLIENTS;
  const failures = new Map<string, { start: number; count: number }>();
  const current = (client: string, now: number) => {
    const e = failures.get(client);
    return e && now - e.start <= windowMs ? e : null;
  };
  const deliveries = createRateLimiter(o.deliveries ?? CITO_DELIVERIES_PER_WINDOW, windowMs);
  return {
    refused: (client, now = Date.now()) => (current(client, now)?.count ?? 0) >= limit,
    invalid: (client, now = Date.now()) => {
      const e = current(client, now);
      if (e) { e.count++; return; }
      failures.delete(client);
      failures.set(client, { start: now, count: 1 });
      if (failures.size > maxClients) failures.delete(failures.keys().next().value as string);
    },
    delivery: (now = Date.now()) => deliveries(now),
  };
}

/** Client key of the anonymous budget: Cloudflare's connecting IP, set by the edge (never by the caller). */
export function citoClientKey(headers: Headers): string {
  return headers.get("cf-connecting-ip")?.trim() || "sem-ip";
}
