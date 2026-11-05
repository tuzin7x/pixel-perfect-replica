import { describe, it, expect } from "vitest";
import { autoLinkDecision, nicknameSimilarity } from "./faceit-identity";
const fc = (x: Partial<any>) => ({ id: "abcdef12-3456", nickname: "KSCERATO", country: "BR", sourceUrl: "https://www.faceit.com/en/players/KSCERATO", hasCs2: true, gamePlayerId: null, ...x });
describe("autoLinkDecision", () => {
  const panda = { id: "1", nickname: "KSCERATO", country: "BR" };
  it("links on same nickname + pro profile", () => {
    expect(autoLinkDecision(panda, fc({ verified: true })).link).toBe(true);
    expect(autoLinkDecision(panda, fc({ skillLevel: 10, elo: 2600, nickname: "kscerato" })).link).toBe(true);
  });
  it("refuses weak or conflicting evidence", () => {
    expect(autoLinkDecision(panda, fc({ skillLevel: 9, elo: 1900 })).link).toBe(false);
    expect(autoLinkDecision(panda, fc({ verified: true, country: "AR" })).link).toBe(false);
    expect(autoLinkDecision(panda, fc({ verified: true, nickname: "KSC" })).link).toBe(false);
    expect(autoLinkDecision(panda, fc({ verified: true, hasCs2: false })).link).toBe(false);
  });
});
describe("nicknameSimilarity", () => {
  it("scores close variants high and unrelated low", () => {
    expect(nicknameSimilarity("FalleN", "FalleNNN")).toBeGreaterThanOrEqual(0.85);
    expect(nicknameSimilarity("yuurih", "yuurihh_")).toBeGreaterThanOrEqual(0.85);
    expect(nicknameSimilarity("art", "xyzq")).toBeLessThan(0.5);
  });
});
