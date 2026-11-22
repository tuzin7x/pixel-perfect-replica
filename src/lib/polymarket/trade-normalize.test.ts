import { describe, expect, it } from "vitest";
import { normalizeDecimal, normalizeTradeTimestamp, parseTradesResponse } from "./wallet-tracker";

// Formato real da Data API v2 (2026-11-21): sem "id", size/price numéricos, timestamp em segundos.
const real = {
  proxy_wallet: "0xe9076a87c5ed90ef16e6fe6529c943baeca0cff6", side: "SELL",
  token_id: "50860331698463120561152450577475791957658415720043247627658729677796683805895",
  condition_id: "0x9c6e740cfaa5e64a60d468584abaa8af84f15bf3c21e71dcad26a501d6c2a239",
  size: 84.2, price: 0.999, timestamp: 1795293355, outcome: "Betclic Apogee Esports", outcome_index: 0,
  transaction_hash: "0xbe8438930ede42c356fa7f980385dd4686ed0b2a20036aaa77460af51823bd61",
};

describe("trades reais da Data API v2", () => {
  it("aceita o trade real e normaliza os campos", () => {
    const [t] = parseTradesResponse({ data: [real] });
    expect(t?.timestamp).toBe("2026-11-21T20:35:55.000Z");
    expect(t?.size).toBe("84.2");
    expect(t?.price).toBe("0.999");
    expect(t?.id).toBe(`${real.transaction_hash}:${real.token_id}:SELL:0`);
  });
  it("recusa tamanho negativo e data inválida", () => {
    expect(normalizeDecimal(-1)).toBeNull();
    expect(normalizeTradeTimestamp("ontem")).toBeNull();
    expect(normalizeTradeTimestamp("2026-11-21T20:35:55Z")).toBe("2026-11-21T20:35:55.000Z");
  });
});
