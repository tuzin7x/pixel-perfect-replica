import { describe, expect, it } from "vitest";
import { validateVault } from "./my-wallet.server";

const ok = { signerAddress: "0x" + "A".repeat(40), funderAddress: "0x" + "b".repeat(40), signatureType: 1, ciphertext: "QUJD".repeat(20), iv: "AAAAAAAAAAAAAAAA", salt: "AAAAAAAAAAAAAAAAAAAAAA==", iterations: 600000 };

describe("validateVault", () => {
  it("accepts ciphertext and lowercases addresses", () => {
    expect(validateVault(ok).signerAddress).toBe("0x" + "a".repeat(40));
  });
  it("refuses anything that looks like a raw private key", () => {
    expect(() => validateVault({ ...ok, ciphertext: "ab".repeat(32) })).toThrow(/sem criptografia/);
  });
  it("refuses weak key derivation and bad addresses", () => {
    expect(() => validateVault({ ...ok, iterations: 1000 })).toThrow();
    expect(() => validateVault({ ...ok, funderAddress: "0x123" })).toThrow();
  });
});
