import { describe, expect, it } from "vitest";
import { normalizePrivateKey, openKey, passwordProblem, sealKey } from "./vault-crypto";

const PK = "0x" + "ab".repeat(32);

describe("browser vault crypto", () => {
  it("seals and opens with the right password, never storing the key in clear", async () => {
    const v = await sealKey(PK, "senha forte 123", 1000);
    expect(v.ciphertext).not.toContain("abab");
    expect(await openKey(v, "senha forte 123")).toBe(PK);
  });
  it("fails with a wrong password", async () => {
    const v = await sealKey(PK, "senha forte 123", 1000);
    await expect(openKey(v, "outra senha 999")).rejects.toThrow("Senha incorreta.");
  });
  it("uses a fresh salt and iv every time", async () => {
    const a = await sealKey(PK, "senha forte 123", 1000), b = await sealKey(PK, "senha forte 123", 1000);
    expect(a.salt).not.toBe(b.salt);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
  it("validates keys and passwords", () => {
    expect(normalizePrivateKey("AB".repeat(32))).toBe(PK);
    expect(() => normalizePrivateKey("0x123")).toThrow(/foram colados 5/);
    expect(normalizePrivateKey(" 0x" + "ab".repeat(16) + "\n" + "ab".repeat(16) + " ")).toBe(PK);
    expect(() => normalizePrivateKey("12345678-abcd-1234-abcd-1234567890ab")).toThrow(/chave de API/);
    expect(() => normalizePrivateKey("0x" + "a".repeat(40))).toThrow(/endereço/);
    expect(passwordProblem("curta1")).not.toBeNull();
    expect(passwordProblem("semnumeroaqui")).not.toBeNull();
    expect(passwordProblem("boa senha 2026")).toBeNull();
  });
});
