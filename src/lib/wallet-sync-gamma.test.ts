import { describe, expect, it } from "vitest";
import { parseGammaOutcomes } from "./wallet-sync.server";

describe("Gamma outcomes (Wallet Tracker)", () => {
  it("lê o texto JSON que a Gamma devolve", () => {
    expect(parseGammaOutcomes('["against All authority", "INFURITY Gaming"]')).toEqual(["against All authority", "INFURITY Gaming"]);
  });
  it("aceita lista e recusa formato inválido", () => {
    expect(parseGammaOutcomes(["A", "B"])).toEqual(["A", "B"]);
    expect(parseGammaOutcomes("não é json")).toBeNull();
    expect(parseGammaOutcomes(42)).toBeNull();
  });
});
