import { describe, expect, it } from "vitest";
import { bellKind } from "./fixers-alerts-bell";

const w = (kind: string, reasons: string[]) => ({ key: "wme:1", wallet: { kind, reasons } });
describe("Fixers bell (owner 2026-11-25: only elite wallets or suspicious matches)", () => {
  it("keeps elite wallets and matches with Suspeita alta, drops everything else", () => {
    expect(bellKind(w("elite", []))).toBe("elite");
    expect(bellKind({ key: "fix:abc:alta" })).toBe("partida");
    expect(bellKind(w("entrou", ["grande", "insider"]))).toBeNull();
    expect(bellKind(w("entrou", ["candidata_elite"]))).toBeNull();
    expect(bellKind({ key: "suspeita:abc:alta" })).toBeNull();
    expect(bellKind({ key: "aprovacao:x" })).toBeNull();
  });
});
