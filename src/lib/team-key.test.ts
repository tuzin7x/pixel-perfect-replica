import { describe, it, expect } from "vitest";
import { teamKey, liquipediaTeamKey, teamKeyNoDotSuffix, isWomenRosterName, liquipediaAliasUsable, liquipediaAliasKeys } from "./team-key";
describe("liquipediaTeamKey", () => {
  it("normalises Liquipedia template names to our team keys", () => {
    expect(liquipediaTeamKey("sparta.ru")).toBe(teamKey("SPARTA"));
    expect(liquipediaTeamKey("pain.a")).toBe(teamKey("paiN Academy"));
    expect(liquipediaTeamKey("empire (american team)")).toBe(teamKey("EMPIRE"));
    expect(liquipediaTeamKey("inox")).toBe(teamKey("INOX Division"));
    expect(liquipediaTeamKey("ef")).toBe(teamKey("Eternal Fire"));
    expect(liquipediaTeamKey("fnatic")).toBe(teamKey("Fnatic"));
  });
  // Review 2026-11-10: ".fe" was dropped like a country suffix, so "mibr.fe" (women's roster)
  // became MIBR: its news and its 21 map results were shown for the men's team.
  it("keeps the women's roster apart: '.fe' and '(female team)' stay in the key", () => {
    expect(liquipediaTeamKey("mibr.fe")).toBe("mibrfe");
    expect(liquipediaTeamKey("mibr.fe")).toBe(teamKey("MIBR fe"));
    expect(liquipediaTeamKey("furia.fe")).toBe(teamKey("FURIA fe"));
    expect(liquipediaTeamKey("imp.fe")).toBe(teamKey("Imperial fe"));
    expect(liquipediaTeamKey("zen (female team)")).toBe("zenfe");
    expect(liquipediaTeamKey("mibr.fe")).not.toBe(teamKey("MIBR"));
    expect(liquipediaTeamKey("zen (female team)")).not.toBe(teamKey("Zen"));
    // Unchanged: countries, academies, plain disambiguators and names that already spell it out.
    expect(liquipediaTeamKey("mibr")).toBe(teamKey("MIBR"));
    expect(liquipediaTeamKey("jam.ua")).toBe("jam");
    expect(liquipediaTeamKey("mibr.a")).toBe(teamKey("MIBR Academy"));
    expect(liquipediaTeamKey("clutchain female")).toBe(teamKey("Clutchain Female"));
    expect(liquipediaTeamKey("cafe")).toBe("cafe");
  });
  it("our own '.fe' names keep the suffix when keyed without the country suffix", () => {
    expect(teamKeyNoDotSuffix("Akuma.fe")).toBe("akumafe");
    expect(teamKeyNoDotSuffix("Nouns.fe")).not.toBe(teamKey("Nouns"));
    expect(teamKeyNoDotSuffix("KUUSAMO.gg")).toBe("kuusamo");
  });
  it("a women's roster alias is usable only on a women's roster (or when linked by hand)", () => {
    expect(["mibr.fe", "MIBR fe", "Clutchain Female", "zen (female team)", "CS2NEWS Ladies"].map(isWomenRosterName)).toEqual([true, true, true, true, true]);
    expect(["mibr", "MIBR Academy", "cafe", "jam.ua", "empire (american team)"].map(isWomenRosterName)).toEqual([false, false, false, false, false]);
    expect(liquipediaAliasUsable("mibr.fe", "MIBR")).toBe(false);
    expect(liquipediaAliasUsable("mibr.fe", "MIBR fe")).toBe(true);
    expect(liquipediaAliasUsable("mibr.fe", "Brazil Queens", "manual")).toBe(true);
    expect(liquipediaAliasUsable("mibr", "MIBR")).toBe(true);
    // The alias map of loadLiquipediaKeyOf / dossierKeyOf drops the two rows found in production.
    const keys = liquipediaAliasKeys([
      { alias: "mibr.fe", method: "name_key", team: { name: "MIBR" } }, { alias: "furia.fe", method: "name_key", team: { name: "FURIA" } },
      { alias: "mibr", method: "name_key", team: { name: "MIBR" } }, { alias: "clutchain female", method: "name_key", team: { name: "Clutchain Female" } },
      { alias: "orphan", method: "name_key", team: null },
    ]);
    expect([...keys]).toEqual([["mibr", "mibr"], ["clutchain female", "clutchainfemale"]]);
  });
});
