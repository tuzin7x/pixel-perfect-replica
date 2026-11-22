import { describe, expect, it } from "vitest";
import { splitNewWalletTrades, walletTradeKey, SYNC_TIME_BUDGET_MS, MAX_WALLETS_PER_SYNC } from "./wallet-sync.server";

const base = {
  transaction_hash: "0xabc",
  condition_id: "0xcond",
  wallet_id: "w1",
  token_id: null,
  side: "BUY",
  outcome_index: 0,
  size: 10,
  price: 0.55,
  timestamp: "2026-11-21T20:00:00.000Z",
  log_index: null,
};

describe("deduplicação de trades da carteira", () => {
  it("trade já gravado (como o banco devolve) é duplicado, não novo", () => {
    const stored = { ...base, size: "10" as unknown as number, price: "0.55" as unknown as number, timestamp: "2026-11-21T20:00:00+00:00" };
    const r = splitNewWalletTrades([base], [stored]);
    expect(r.fresh).toHaveLength(0);
    expect(r.duplicates).toBe(1);
  });

  it("repetido no mesmo lote é gravado uma vez só", () => {
    const r = splitNewWalletTrades([base, { ...base }], []);
    expect(r.fresh).toHaveLength(1);
    expect(r.duplicates).toBe(1);
  });

  it("mesmo hash com lado diferente é outro trade", () => {
    const r = splitNewWalletTrades([base, { ...base, side: "SELL" }], []);
    expect(r.fresh).toHaveLength(2);
  });

  it("token_id e log_index nulos equivalem a '' e -1, como no índice único", () => {
    expect(walletTradeKey(base)).toBe(walletTradeKey({ ...base, log_index: -1 }));
  });

  it("limites da sincronização controlada: 20 carteiras e orçamento abaixo dos 30 s do Worker", () => {
    expect(MAX_WALLETS_PER_SYNC).toBe(20);
    expect(SYNC_TIME_BUDGET_MS).toBeLessThan(30_000);
  });
});
