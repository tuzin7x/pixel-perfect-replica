/**
 * Re-audit F11 (2026-11-14): a FACEIT result check that failed (timeout, 429) answered 202, so FACEIT
 * never sent the event again and the receipt stayed `verification_failed` for good (89 rows in
 * production). The hourly FACEIT job now re-checks due receipts: bounded, backed off, claimed
 * atomically (never twice), with a final state at the cap and no API call without a key.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { FACEIT_VERIFY_MAX_ATTEMPTS, nextVerifyAt, retryFaceitVerifications, verifyReceipt } from "@/lib/ingestion/faceit-webhook.server";

type Row = { id: string; entity_id: string; event: string; processing_status: string; verify_attempts: number;
  next_verify_at: string | null; received_at: string; verified_result?: unknown; error_code?: string | null; fetched_at?: string | null };
const cmp = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));

function fakeDb(rows: Row[], o: { missingColumns?: boolean; beforeClaim?: () => void } = {}) {
  return {
    from() {
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "update" = "select", payload: Partial<Row> = {}, lim = Infinity, head = false, orderBy: string | null = null;
      const f = (k: keyof Row, test: (v: unknown) => boolean) => { filters.push(r => r[k] != null && test(r[k])); return q; };
      const q = {
        select(_c?: string, opt?: { head?: boolean }) { if (opt?.head) head = true; return q; },
        update(p: Partial<Row>) { op = "update"; payload = p; return q; },
        eq(k: keyof Row, v: unknown) { filters.push(r => r[k] === v); return q; },
        is(k: keyof Row, v: unknown) { filters.push(r => (r[k] ?? null) === v); return q; },
        lt: (k: keyof Row, v: unknown) => f(k, x => cmp(x, v) < 0),
        lte: (k: keyof Row, v: unknown) => f(k, x => cmp(x, v) <= 0),
        gte: (k: keyof Row, v: unknown) => f(k, x => cmp(x, v) >= 0),
        order(k: string) { orderBy = k; return q; },
        limit(n: number) { lim = n; return q; },
        async maybeSingle() {
          if (op === "update") o.beforeClaim?.();
          const r = rows.find(x => filters.every(t => t(x)));
          if (r && op === "update") Object.assign(r, payload);
          return { data: r ? { id: r.id, verify_attempts: r.verify_attempts } : null, error: null };
        },
        then(ok: (v: unknown) => unknown) {
          const hit = rows.filter(x => filters.every(t => t(x)));
          if (op === "update") { hit.forEach(r => Object.assign(r, payload)); return Promise.resolve({ error: null }).then(ok); }
          if (o.missingColumns) return Promise.resolve({ data: null, count: null, error: { code: "42703", message: "column faceit_webhook_events.verify_attempts does not exist" } }).then(ok);
          if (head) return Promise.resolve({ count: hit.length, error: null }).then(ok);
          if (orderBy) hit.sort((a, b) => cmp(a[orderBy as keyof Row], b[orderBy as keyof Row]));
          return Promise.resolve({ data: hit.slice(0, lim), error: null }).then(ok);
        },
      };
      return q;
    },
  };
}

const T = Date.parse("2026-11-14T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const finished = { match_id: "1-abcd-1234", status: "FINISHED", results: { winner: "faction1", score: { faction1: 2, faction2: 0 } } };
const failed = (over: Partial<Row> = {}): Row => ({ id: "r1", entity_id: "1-abcd-1234", event: "match_status_finished",
  processing_status: "verification_failed", verify_attempts: 1, next_verify_at: iso(T + 10 * 60_000), received_at: iso(T), ...over });
const timeout = async () => { throw new Error("faceit_http_429"); };

describe("FACEIT result re-check after a failed verification (re-audit F11)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("a failure at receipt schedules the next slot; a later success is recorded exactly once", async () => {
    const rows = [failed({ processing_status: "received", verify_attempts: 0, next_verify_at: null })];
    const db = fakeDb(rows);
    expect(await verifyReceipt(db, "r1", "1-abcd-1234", 0, timeout, () => T)).toBe("verification_failed");
    expect(rows[0]).toMatchObject({ verify_attempts: 1, next_verify_at: iso(T + 10 * 60_000), error_code: "faceit_http_429" });
    const fetchMatch = vi.fn(async () => finished);
    expect((await retryFaceitVerifications(db, { now: T + 5 * 60_000, fetchMatch })).due).toBe(0); // not due yet
    const r = await retryFaceitVerifications(db, { now: T + 11 * 60_000, fetchMatch });
    expect(r).toMatchObject({ due: 1, retried: 1, verified: 1, failed: 0 });
    expect(rows[0]).toMatchObject({ processing_status: "verified", next_verify_at: null, verify_attempts: 2 });
    expect((await retryFaceitVerifications(db, { now: T + 3600_000, fetchMatch })).due).toBe(0);
    expect(fetchMatch).toHaveBeenCalledTimes(1);
  });

  it("repeated failures back off and stop at the cap, in a final state that is counted", async () => {
    const rows = [failed()];
    const db = fakeDb(rows);
    const fetchMatch = vi.fn(timeout);
    let t = T;
    for (let i = 0; i < 40 && rows[0]!.next_verify_at; i++) {
      t = Date.parse(rows[0]!.next_verify_at!) + 1000;
      await retryFaceitVerifications(db, { now: t, fetchMatch });
    }
    expect(rows[0]).toMatchObject({ processing_status: "verification_failed", verify_attempts: FACEIT_VERIFY_MAX_ATTEMPTS, next_verify_at: null });
    expect(fetchMatch).toHaveBeenCalledTimes(FACEIT_VERIFY_MAX_ATTEMPTS - 1); // the first check was at receipt
    const after = await retryFaceitVerifications(db, { now: t + 30 * 24 * 3600_000 - 1, fetchMatch });
    expect(after).toMatchObject({ due: 0, exhausted: 1 });
    expect(fetchMatch).toHaveBeenCalledTimes(FACEIT_VERIFY_MAX_ATTEMPTS - 1);
    // waits grow: 10 min, 30 min, 2 h, 6 h, 24 h
    expect([1, 2, 3, 4, 5].map(n => Date.parse(nextVerifyAt(n, T)!) - T)).toEqual([600_000, 1_800_000, 7_200_000, 21_600_000, 86_400_000]);
    expect(nextVerifyAt(FACEIT_VERIFY_MAX_ATTEMPTS, T)).toBeNull();
  });

  it("without FACEIT_API_KEY: no API call at all, and a key error never uses up an attempt", async () => {
    vi.stubEnv("FACEIT_API_KEY", "");
    const rows = [failed({ next_verify_at: iso(T) })];
    const r = await retryFaceitVerifications(fakeDb(rows), { now: T + 60_000 });
    expect(r.skipped).toBe("faceit_key_missing");
    expect(rows[0]!.verify_attempts).toBe(1);
    const missing = async () => { throw new Error("faceit_key_missing"); };
    rows[0]!.processing_status = "received";
    await verifyReceipt(fakeDb(rows), "r1", "1-abcd-1234", 1, missing, () => T);
    expect(rows[0]).toMatchObject({ verify_attempts: 1, next_verify_at: iso(T), error_code: "faceit_key_missing" });
  });

  it("a receipt taken by a FACEIT retry in the meantime is not checked twice", async () => {
    const rows = [failed({ next_verify_at: iso(T) })];
    const db = fakeDb(rows, { beforeClaim: () => { rows[0]!.processing_status = "received"; } });
    const fetchMatch = vi.fn(async () => finished);
    expect(await retryFaceitVerifications(db, { now: T + 60_000, fetchMatch })).toMatchObject({ due: 1, retried: 0 });
    expect(fetchMatch).not.toHaveBeenCalled();
  });

  it("bounded per run and by the time left; old receipts are no longer re-checked", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => failed({ id: "r" + i, next_verify_at: iso(T + i) }));
    const fetchMatch = vi.fn(async () => finished);
    expect((await retryFaceitVerifications(fakeDb(rows), { now: T + 60_000, fetchMatch })).retried).toBe(5);
    const clock = () => T + 60_000;
    const late = await retryFaceitVerifications(fakeDb(rows), { now: T + 60_000, fetchMatch, deadline: T + 60_000 + 6_000, clock });
    expect(late.retried).toBe(0);
    const old = [failed({ received_at: iso(T - 31 * 24 * 3600_000), next_verify_at: iso(T) })];
    expect((await retryFaceitVerifications(fakeDb(old), { now: T + 60_000, fetchMatch })).due).toBe(0);
  });

  it("a claim that never finished (worker died) is requeued and counted; a live claim is untouched", async () => {
    const rows = [
      failed({ id: "dead", processing_status: "received", verify_attempts: 2, next_verify_at: null, fetched_at: iso(T - 20 * 60_000) }),
      failed({ id: "never", processing_status: "received", verify_attempts: 0, next_verify_at: null, fetched_at: null, received_at: iso(T - 30 * 60_000) }),
      failed({ id: "live", processing_status: "received", verify_attempts: 1, next_verify_at: null, fetched_at: iso(T - 60_000) }),
    ];
    const fetchMatch = vi.fn(async () => finished);
    const r = await retryFaceitVerifications(fakeDb(rows), { now: T, fetchMatch });
    expect(r.requeued).toBe(2);
    expect(rows.find(x => x.id === "dead")).toMatchObject({ processing_status: "verification_failed", error_code: "interrupted", verify_attempts: 3 });
    expect(rows.find(x => x.id === "never")).toMatchObject({ processing_status: "verification_failed", verify_attempts: 1 });
    expect(rows.find(x => x.id === "live")).toMatchObject({ processing_status: "received", verify_attempts: 1 });
    expect(fetchMatch).not.toHaveBeenCalled(); // requeued with a wait, not re-checked in the same breath
  });
  it("migration 0178 pending: skipped, nothing touched", async () => {
    const rows = [failed({ next_verify_at: iso(T) })];
    const r = await retryFaceitVerifications(fakeDb(rows, { missingColumns: true }), { now: T + 60_000, fetchMatch: async () => finished });
    expect(r.skipped).toBe("migration_pending");
    expect(rows[0]!.processing_status).toBe("verification_failed");
  });
});
