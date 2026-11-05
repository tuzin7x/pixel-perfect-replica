import { describe, it, expect } from "vitest";
import { teamKey, liquipediaTeamKey } from "./team-key";
describe("liquipediaTeamKey", () => {
  it("normalises Liquipedia template names to our team keys", () => {
    expect(liquipediaTeamKey("sparta.ru")).toBe(teamKey("SPARTA"));
    expect(liquipediaTeamKey("pain.a")).toBe(teamKey("paiN Academy"));
    expect(liquipediaTeamKey("empire (american team)")).toBe(teamKey("EMPIRE"));
    expect(liquipediaTeamKey("inox")).toBe(teamKey("INOX Division"));
    expect(liquipediaTeamKey("ef")).toBe(teamKey("Eternal Fire"));
    expect(liquipediaTeamKey("fnatic")).toBe(teamKey("Fnatic"));
  });
});
