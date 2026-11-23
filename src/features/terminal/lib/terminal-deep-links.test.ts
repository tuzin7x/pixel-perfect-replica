import { describe, expect, it } from "vitest";
import { parseTerminalDeepLink, terminalMovementHash } from "./terminal-deep-links";

const uuid = "5264d454-b67b-40ec-b75a-facc18e5f4db";
const movement = 'side-switch:["0xabc",["wallet-1"],["trade-1","trade-2"],""]';

describe("Terminal deep links", () => {
  it("opens a stored alert or trade only with a valid UUID", () => {
    expect(parseTerminalDeepLink(`#alert-${uuid}`)).toEqual({ kind: "alert", id: uuid });
    expect(parseTerminalDeepLink(`trade-${uuid.toUpperCase()}`)).toEqual({ kind: "trade", id: uuid });
    expect(parseTerminalDeepLink("#alert-not-an-identifier")).toBeNull();
    expect(parseTerminalDeepLink("#trade-123")).toBeNull();
  });

  it("round-trips movement identities containing JSON, punctuation and Unicode", () => {
    for (const id of [movement, "venda → compra / R$ 1.000", "x%foo?bar#baz"]) {
      expect(parseTerminalDeepLink(`#${terminalMovementHash(id)}`))
        .toEqual({ kind: "movement", id });
    }
  });

  it("refuses malformed and oversized URL fragments without throwing", () => {
    expect(parseTerminalDeepLink("#movement-%ZZ")).toBeNull();
    expect(parseTerminalDeepLink("#movement-")).toBeNull();
    expect(parseTerminalDeepLink("movement-" + "a".repeat(4097))).toBeNull();
    expect(parseTerminalDeepLink("#wallet-" + uuid)).toBeNull();
  });
});
