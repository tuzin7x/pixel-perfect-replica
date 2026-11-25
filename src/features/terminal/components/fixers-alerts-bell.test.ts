import { describe, expect, it } from "vitest";
import { bellKind } from "./fixers-alerts-bell";

const w = (kind: string, reasons: string[]) => ({ wallet: { kind, reasons } });
describe("Fixers bell (owner 2026-11-25)", () => {
  it("keeps only elite, real suspicion and elite candidates", () => {
    expect(bellKind(w("elite", []))).toBe("elite");
    expect(bellKind(w("entrou", ["grande", "insider"]))).toBe("suspeita");
    expect(bellKind(w("aumentou", ["marcada"]))).toBe("suspeita");
    expect(bellKind(w("entrou", ["nova", "candidata_elite"]))).toBe("candidata");
    expect(bellKind(w("aumentou", ["grande", "nova", "trocou_de_lado"]))).toBeNull();
    expect(bellKind(w("entrou", ["seguida"]))).toBeNull();
    expect(bellKind({})).toBeNull();
  });
});
