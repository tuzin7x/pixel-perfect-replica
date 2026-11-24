import { describe, expect, it } from "vitest";
import { execWait } from "./exec-bridge.server";
import { REAL_ACCOUNT_USER_ID } from "./real-account";

/** Minimal db stub: real_orders select / claim update / events insert. */
function db(rows: any[]) {
  const claimed: string[] = [];
  const q = (table: string) => {
    const st: any = { op: "select", filters: {} as Record<string, unknown> };
    const api: any = {
      select: () => api, eq: (k: string, v: unknown) => { st.filters[k] = v; return api; }, gte: () => api, order: () => api,
      limit: async () => ({ data: rows.filter((r) => r.status === "eligible") }),
      update: () => { st.op = "update"; return api; },
      maybeSingle: async () => {
        const r = rows.find((x) => x.id === st.filters.id && x.status === "eligible");
        if (!r) return { data: null };
        r.status = "submitted"; claimed.push(r.id); return { data: { id: r.id } };
      },
      insert: async () => ({ error: null }),
    };
    void table; return api;
  };
  return { from: q, claimed };
}

describe("execWait (instant manual orders)", () => {
  it("hands over the queued order already claimed, only for an account the robot can send for", async () => {
    const rows = [{ id: "11111111-1111-1111-1111-111111111111", status: "eligible", token_id: "t", side: "BUY", limit_price: 0.5, amount_cents: 1000, outcome: "A", condition_id: "c", requested_by: null }];
    const d = db(rows);
    let t = 0;
    const none = await execWait(d as any, { principalReady: false, holdMs: 600 }, () => (t += 100), async () => {});
    expect(none.order).toBeNull();
    const r = await execWait(d as any, { principalReady: true, holdMs: 600 }, () => (t += 100), async () => {});
    expect(r.order).toMatchObject({ id: rows[0]!.id, tokenId: "t", amountCents: 1000 });
    expect(d.claimed).toEqual([rows[0]!.id]);
    const again = await execWait(d as any, { principalReady: true, holdMs: 600 }, () => (t += 100), async () => {});
    expect(again.order).toBeNull(); // claimed once, never twice
  });
  it("a friend's order waits until the robot reports that friend's key as ready", async () => {
    const friend = "22222222-2222-2222-2222-222222222222";
    const rows = [{ id: "33333333-3333-3333-3333-333333333333", status: "eligible", token_id: "t", side: "SELL", limit_price: 0.4, amount_cents: 500, outcome: "B", condition_id: "c", requested_by: friend }];
    const d = db(rows);
    let t = 0;
    expect((await execWait(d as any, { principalReady: true, holdMs: 600 }, () => (t += 100), async () => {})).order).toBeNull();
    expect((await execWait(d as any, { principalReady: false, readyUsers: [friend], holdMs: 600 }, () => (t += 100), async () => {})).order?.userId).toBe(friend);
    void REAL_ACCOUNT_USER_ID;
  });
});
