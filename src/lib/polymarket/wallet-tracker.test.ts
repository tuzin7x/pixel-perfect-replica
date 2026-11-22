import { describe, it, expect } from "vitest";
import {
  validateWalletAddress,
  validateConditionId,
  validateTokenId,
  parseTradesResponse,
  type TradeRecord,
} from "./wallet-tracker";

describe("wallet-tracker validators", () => {
  describe("validateWalletAddress", () => {
    it("accepts valid Ethereum address", () => {
      expect(validateWalletAddress("0x1234567890123456789012345678901234567890")).toBe(true);
      expect(validateWalletAddress("0xabcdefABCDEF1234567890123456789012345678")).toBe(true);
      expect(validateWalletAddress("0x0000000000000000000000000000000000000000")).toBe(true);
    });

    it("rejects invalid addresses", () => {
      expect(validateWalletAddress("")).toBe(false);
      expect(validateWalletAddress("0x123")).toBe(false);
      expect(validateWalletAddress("1234567890123456789012345678901234567890")).toBe(false);
      expect(validateWalletAddress("0xGHIJKLMNOPQRSTUVWXYZ12345678901234567890")).toBe(false);
      expect(validateWalletAddress("0x123456789012345678901234567890123456789")).toBe(false); // 39 chars
      expect(validateWalletAddress("0x12345678901234567890123456789012345678901")).toBe(false); // 41 chars
    });
  });

  describe("validateConditionId", () => {
    it("accepts valid bytes32 condition ID", () => {
      // 64 hex chars after 0x (0x + 64 chars = 66 total)
      expect(
        validateConditionId("0x1234567890123456789012345678901234567890123456789012345678901234"),
      ).toBe(true);
      // 64 hex chars: exactly 64 hex chars after 0x
      expect(
        validateConditionId("0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"),
      ).toBe(true);
    });

    it("rejects invalid condition IDs", () => {
      expect(validateConditionId("")).toBe(false);
      expect(validateConditionId("0x123")).toBe(false);
      expect(
        validateConditionId("1234567890123456789012345678901234567890123456789012345678901234"),
      ).toBe(false);
      expect(
        validateConditionId("0x123456789012345678901234567890123456789012345678901234567890123"),
      ).toBe(false); // 63 chars
      expect(
        validateConditionId("0x12345678901234567890123456789012345678901234567890123456789012345"),
      ).toBe(false); // 65 chars
    });
  });

  describe("validateTokenId", () => {
    it("accepts valid bytes32 hex token ID", () => {
      expect(
        validateTokenId("0x1234567890123456789012345678901234567890123456789012345678901234"),
      ).toBe(true);
    });

    it("accepts valid decimal token ID", () => {
      expect(validateTokenId("123456789012345678901234567890")).toBe(true);
      expect(validateTokenId("1")).toBe(true);
      expect(validateTokenId("999999999999999999999999999999")).toBe(true);
    });

    it("rejects invalid token IDs", () => {
      expect(validateTokenId("")).toBe(false);
      expect(validateTokenId("abc")).toBe(false);
      expect(validateTokenId("0x123")).toBe(false);
      expect(
        validateTokenId("0x123456789012345678901234567890123456789012345678901234567890123"),
      ).toBe(false);
      expect(validateTokenId("-1")).toBe(false);
      expect(validateTokenId("12.34")).toBe(false);
    });
  });
});

describe("parseTradesResponse", () => {
  const validTrade = {
    id: "trade_123",
    proxy_wallet: "0x1234567890123456789012345678901234567890",
    condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
    token_id: "123456789012345678901234567890",
    size: "100.0",
    price: "0.55",
    side: "BUY",
    timestamp: "2026-11-21T10:00:00Z",
    outcome: "Yes",
    outcome_index: 0,
    // 0x + 64 hex chars
    transaction_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    fee: "0.01",
    // 0x + 40 hex chars
    maker: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
    taker: "0x1234567890123456789012345678901234567890",
    block_number: 12345678,
    log_index: 5,
  };

  it("parses valid trade response", () => {
    const response = { data: [validTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.id).toBe("trade_123");
    expect(trades[0]!.proxy_wallet).toBe(validTrade.proxy_wallet);
    expect(trades[0]!.condition_id).toBe(validTrade.condition_id);
    expect(trades[0]!.token_id).toBe(validTrade.token_id);
    expect(trades[0]!.side).toBe("BUY");
    expect(trades[0]!.fee).toBe("0.01");
    expect(trades[0]!.maker).toBe(validTrade.maker);
  });

  it("parses valid trade with bytes32 token_id", () => {
    const tradeWithHexToken = {
      ...validTrade,
      token_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
    };
    const response = { data: [tradeWithHexToken] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.token_id).toBe(tradeWithHexToken.token_id);
  });

  it("parses valid trade with SELL side", () => {
    const sellTrade = { ...validTrade, side: "SELL" };
    const response = { data: [sellTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.side).toBe("SELL");
  });

  it("ignores trades with missing required fields", () => {
    const incompleteTrade = { ...validTrade };
    delete (incompleteTrade as Record<string, unknown>).proxy_wallet;
    const response = { data: [incompleteTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid side", () => {
    const invalidSideTrade = { ...validTrade, side: "INVALID" };
    const response = { data: [invalidSideTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid condition_id", () => {
    const invalidConditionTrade = { ...validTrade, condition_id: "0x123" };
    const response = { data: [invalidConditionTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid token_id", () => {
    const invalidTokenTrade = { ...validTrade, token_id: "invalid" };
    const response = { data: [invalidTokenTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid proxy_wallet", () => {
    const invalidWalletTrade = { ...validTrade, proxy_wallet: "not_an_address" };
    const response = { data: [invalidWalletTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid transaction_hash", () => {
    const invalidHashTrade = { ...validTrade, transaction_hash: "0x123" };
    const response = { data: [invalidHashTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with invalid outcome_index", () => {
    const invalidOutcomeTrade = { ...validTrade, outcome_index: -1 };
    const response = { data: [invalidOutcomeTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores trades with non-integer outcome_index", () => {
    const invalidOutcomeTrade = { ...validTrade, outcome_index: 1.5 };
    const response = { data: [invalidOutcomeTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("ignores non-object items in data array", () => {
    const response = { data: [validTrade, null, "string", 123, undefined] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(1);
  });

  it("returns empty array for empty data", () => {
    const response = { data: [] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(0);
  });

  it("throws on invalid response structure (not an object)", () => {
    expect(() => parseTradesResponse(null)).toThrow("Resposta inválida: não é um objeto");
    expect(() => parseTradesResponse("string")).toThrow("Resposta inválida: não é um objeto");
    expect(() => parseTradesResponse(123)).toThrow("Resposta inválida: não é um objeto");
  });

  it("throws on missing data array", () => {
    expect(() => parseTradesResponse({})).toThrow(
      "Resposta inválida: campo 'data' ausente ou não é array",
    );
    expect(() => parseTradesResponse({ data: "not_array" })).toThrow(
      "Resposta inválida: campo 'data' ausente ou não é array",
    );
  });

  it("preserves optional fields when present", () => {
    const response = { data: [validTrade] };
    const trades = parseTradesResponse(response);
    expect(trades[0]!.fee).toBe("0.01");
    expect(trades[0]!.maker).toBe(validTrade.maker);
    expect(trades[0]!.taker).toBe(validTrade.taker);
    expect(trades[0]!.block_number).toBe(12345678);
    expect(trades[0]!.log_index).toBe(5);
  });

  it("handles optional fields as undefined when absent", () => {
    const minimalTrade = {
      id: "trade_123",
      proxy_wallet: "0x1234567890123456789012345678901234567890",
      condition_id: "0x1234567890123456789012345678901234567890123456789012345678901234",
      token_id: "123456789012345678901234567890",
      size: "100.0",
      price: "0.55",
      side: "BUY",
      timestamp: "2026-11-21T10:00:00Z",
      outcome: "Yes",
      outcome_index: 0,
      // 0x + 64 hex chars (64 'a's)
      transaction_hash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };
    const response = { data: [minimalTrade] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.fee).toBeUndefined();
    expect(trades[0]!.maker).toBeUndefined();
    expect(trades[0]!.taker).toBeUndefined();
    expect(trades[0]!.block_number).toBeUndefined();
    expect(trades[0]!.log_index).toBeUndefined();
  });

  it("parses multiple valid trades", () => {
    const trade2 = {
      ...validTrade,
      id: "trade_456",
      side: "SELL",
      outcome: "No",
      outcome_index: 1,
    };
    const response = { data: [validTrade, trade2] };
    const trades = parseTradesResponse(response);
    expect(trades).toHaveLength(2);
    expect(trades[0]!.side).toBe("BUY");
    expect(trades[1]!.side).toBe("SELL");
  });
});
