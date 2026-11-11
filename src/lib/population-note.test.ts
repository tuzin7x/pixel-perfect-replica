import { describe, expect, it } from "vitest";
import { daysLabel, populationNote } from "./population-note";

describe("populationNote", () => {
  const c = { decided: 139, preliminaryDecided: 37, preliminaryDays: ["2026-11-03"], modelDecided: 102 };
  it("says the public WinRate includes the preliminary picks, with both n", () => {
    const t = populationNote(c)!;
    expect(t).toContain("só palpites gravados com odd real da Polymarket: 139 resolvidos");
    expect(t).toContain("37 preliminares de 03/11");
    expect(t).toContain("preço de fechamento da Polymarket");
    expect(t).toContain("populações diferentes");
  });
  it("adds the market scoreboard n when known", () => {
    expect(populationNote(c, 53)).toContain("preço de fechamento da Polymarket (53 jogos)");
    expect(populationNote(c, 1)).toContain("(1 jogo)");
  });
  it("no preliminary picks: no preliminary sentence; empty: nothing", () => {
    expect(populationNote({ decided: 5, preliminaryDecided: 0, preliminaryDays: [], modelDecided: 5 })).not.toContain("preliminar");
    expect(populationNote({ decided: 0, preliminaryDecided: 0, preliminaryDays: [], modelDecided: 0 })).toBeNull();
    expect(populationNote(undefined)).toBeNull();
  });
  it("labels days as dd/mm in order", () => {
    expect(daysLabel(["2026-11-04", "2026-11-03", "2026-11-03"])).toBe("03/11 e 04/11");
    expect(daysLabel(["2026-11-05", "2026-11-03", "2026-11-04"])).toBe("03/11, 04/11 e 05/11");
    expect(daysLabel([])).toBe("");
  });
});
