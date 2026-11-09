import { describe, expect, it } from "vitest";
import { pendingFallback } from "./bot-pick-signal";

describe("pendingFallback", () => {
  it("shows loading/failed dossier states instead of a false Skippar", () => {
    expect(pendingFallback("Analisando histórico…")).toBe("Analisando histórico…");
    expect(pendingFallback("Análise indisponível")).toBe("Análise indisponível");
  });
  it("keeps Skippar (undefined -> default) for real abstentions and leans", () => {
    expect(pendingFallback("—")).toBeUndefined();
    expect(pendingFallback("Tendência: X · não validada")).toBeUndefined();
    expect(pendingFallback(null)).toBeUndefined();
  });
});
