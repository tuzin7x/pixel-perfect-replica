import { describe, expect, it } from "vitest";
import { friendlyOrderReason } from "./order-reason";

describe("friendly order reasons (owner 2026-11-26)", () => {
  it("translates Polymarket refusals and keeps the original as technical detail", () => {
    const r = friendlyOrderReason("maker address not allowed, please use the deposit wallet flow");
    expect(r.text).toMatch(/carteira de depósito/);
    expect(r.tech).toBe("maker address not allowed, please use the deposit wallet flow");
    expect(friendlyOrderReason("not enough balance / allowance").text).toMatch(/Saldo insuficiente/);
    expect(friendlyOrderReason("request timed out").text).toMatch(/não respondeu a tempo/);
  });
  it("keeps our own Portuguese reasons as they are", () => {
    expect(friendlyOrderReason("Ignorado: acima do limite do dia")).toEqual({ text: "Ignorado: acima do limite do dia", tech: null });
    expect(friendlyOrderReason(null)).toEqual({ text: "", tech: null });
  });
});
