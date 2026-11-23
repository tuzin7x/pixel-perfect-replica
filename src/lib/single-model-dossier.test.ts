import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SINGLE_MODEL } from "@/lib/engine/single-model";

// Caçador de Bugs 2026-11-17: under p12 the dossier still read the V6 consensus history (up to 20 000
// finished matches, 5 s cap) on every call and threw the result away, inside the pick-recording budget.
describe("p12 dossier skips the switched-off V6 consensus read", () => {
  it("the history read only runs when the single-model policy is off", () => {
    const src = readFileSync("src/lib/opinions/pregame-insights.server.ts", "utf8");
    const calls = src.split("\n").filter((line) => line.includes("await consensusProbabilities("));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("SINGLE_MODEL?null:");
    expect(SINGLE_MODEL).toBe(true);
  });
});
