import { describe, expect, it } from "vitest";
import { pendingFallback } from "./bot-pick-signal";

describe("pendingFallback", () => {
  it("shows loading/failed dossier states instead of a false Skippar", () => {
    expect(pendingFallback("Analisando histórico…")).toBe("Analisando histórico…");
    expect(pendingFallback("Análise indisponível")).toBe("Análise indisponível");
  });
  it("passes every publication state through (audit Z3) and keeps the default only for unknown text", () => {
    // "—" (no teams / not a pregame fixture) used to become "Skippar", a false abstention.
    expect(pendingFallback("—")).toBe("—");
    expect(pendingFallback("Aguardando janela")).toBe("Aguardando janela");
    expect(pendingFallback("Sem odd · sem palpite")).toBe("Sem odd · sem palpite");
    expect(pendingFallback("Tendência: X · não validada")).toBeUndefined();
    expect(pendingFallback(null)).toBeUndefined();
  });
});
