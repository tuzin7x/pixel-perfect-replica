import { describe, it, expect } from "vitest";
import { matchImportance } from "./match-importance";
describe("matchImportance", () => {
  it("labels finals, elimination, playoffs and qualifiers", () => {
    expect(matchImportance("Grand Final", "s", "bo5")).toMatchObject({ level: "decisiva" });
    expect(matchImportance("Lower Bracket Round 1", "a", "bo3").level).toBe("decisiva");
    expect(matchImportance("Playoffs", "b", "bo3").level).toBe("alta");
    expect(matchImportance("Play-In Group A", "b", "bo3").level).toBe("alta");
    expect(matchImportance("Group A", "b", "bo1")).toMatchObject({ level: "normal", reasons: ["Fase: Group A"] });
    expect(matchImportance(null, null, null).reasons).toEqual(["Fase não informada pela fonte"]);
  });
});
