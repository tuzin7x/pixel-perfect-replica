import { describe, expect, it, vi } from "vitest";
import { saveWalletAnalytics } from "./wallet-analytics-write.server";

function database(error: unknown = null) {
  const rows: any[] = [
    { id: "scoped", wallet_id: "w", calculated_for_market: "condition" },
    {
      id: "global",
      wallet_id: "w",
      calculated_for_market: null,
      realized_pnl: 42,
      win_rate: 0.75,
      sharpe_ratio: 1.2,
    },
  ];
  const updates: any[] = [],
    inserts: any[] = [],
    signals: AbortSignal[] = [];
  const from = vi.fn(() => {
    let selected = [...rows],
      update: any,
      insert: any;
    const q: any = {
      select() {
        return q;
      },
      eq(key: string, value: unknown) {
        selected = selected.filter((r) => (r as any)[key] === value);
        return q;
      },
      is(key: string, value: unknown) {
        return q.eq(key, value);
      },
      order() {
        return q;
      },
      limit() {
        return q;
      },
      maybeSingle() {
        return q;
      },
      abortSignal(signal: AbortSignal) {
        signals.push(signal);
        return q;
      },
      update(value: any) {
        update = value;
        return q;
      },
      insert(value: any) {
        insert = value;
        return q;
      },
      then(resolve: any) {
        if (update) {
          updates.push({ id: selected[0]?.id, row: update });
          for (const row of selected) Object.assign(row, update);
        }
        if (insert) inserts.push(insert);
        return Promise.resolve({ data: selected[0] ?? null, error }).then(resolve);
      },
    };
    return q;
  });
  return { db: { from } as any, from, updates, inserts, signals, rows };
}

describe("wallet analytics writer scopes", () => {
  it("updates the global row without choosing an older market row", async () => {
    const { db, updates } = database();
    expect(await saveWalletAnalytics(db, { wallet_id: "w", total_trades: 4 })).toEqual({
      error: null,
    });
    expect(updates).toEqual([{ id: "global", row: { wallet_id: "w", total_trades: 4 } }]);
  });
  it("updates only the requested market analytics scope", async () => {
    const { db, updates } = database();
    await saveWalletAnalytics(db, {
      wallet_id: "w",
      total_trades: 4,
      calculated_for_market: "condition",
    });
    expect(updates[0].id).toBe("scoped");
  });
  it("does not write after a failed read", async () => {
    const error = { message: "database unavailable" };
    const { db, updates, from } = database(error);
    expect(await saveWalletAnalytics(db, { wallet_id: "w" })).toEqual({ error });
    expect(from).toHaveBeenCalledOnce();
    expect(updates).toEqual([]);
  });
  it("forwards one abort signal to both read and write", async () => {
    const { db, signals } = database();
    const signal = new AbortController().signal;
    await saveWalletAnalytics(db, { wallet_id: "w" }, signal);
    expect(signals).toEqual([signal, signal]);
  });
  it("preserves measured financial metrics when only trade aggregates are updated", async () => {
    const { db, rows } = database();
    await saveWalletAnalytics(db, { wallet_id: "w", total_trades: 4 });
    expect(rows.find((row) => row.id === "global")).toMatchObject({
      total_trades: 4,
      realized_pnl: 42,
      win_rate: 0.75,
      sharpe_ratio: 1.2,
    });
  });
  it("initializes unknown financial metrics as null only on insert", async () => {
    const { db, inserts } = database();
    await saveWalletAnalytics(db, { wallet_id: "new", total_trades: 2 });
    expect(inserts).toEqual([
      {
        wallet_id: "new",
        total_trades: 2,
        realized_pnl: null,
        unrealized_pnl: null,
        win_rate: null,
        avg_return: null,
        sharpe_ratio: null,
        max_drawdown: null,
      },
    ]);
  });
  it("keeps an explicitly calculated zero supplied on insert", async () => {
    const { db, inserts } = database();
    await saveWalletAnalytics(db, {
      wallet_id: "new",
      realized_pnl: 0,
      win_rate: 0,
      sharpe_ratio: 0,
    });
    expect(inserts[0]).toMatchObject({ realized_pnl: 0, win_rate: 0, sharpe_ratio: 0 });
  });
});
