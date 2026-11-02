import { describe, expect, it } from "vitest";
import { normalizeFormat, slugify, teamMatchKey, toUtcIso } from "./normalize";

describe("normalize", () => {
  it("slugify strips accents and symbols", () => {
    expect(slugify("Natus Vincere")).toBe("natus-vincere");
    expect(slugify("  FURIA Esports! ")).toBe("furia-esports");
    expect(slugify("Ninjas in Pyjamas ç")).toBe("ninjas-in-pyjamas-c");
  });

  it("teamMatchKey treats common suffixes as the same team", () => {
    expect(teamMatchKey("Team Vitality")).toBe(teamMatchKey("Vitality"));
    expect(teamMatchKey("FURIA Esports")).toBe(teamMatchKey("FURIA"));
    expect(teamMatchKey("MOUZ")).not.toBe(teamMatchKey("FURIA"));
  });

  it("normalizeFormat accepts provider variants", () => {
    expect(normalizeFormat("bo3")).toBe("BO3");
    expect(normalizeFormat("Best of 5")).toBe("BO5");
    expect(normalizeFormat(1)).toBe("BO1");
    expect(normalizeFormat("bo2")).toBeNull();
    expect(normalizeFormat(null)).toBeNull();
  });

  it("toUtcIso converts zoned dates to UTC", () => {
    expect(toUtcIso("2026-11-02T18:00:00-03:00")).toBe("2026-11-02T21:00:00.000Z");
    expect(toUtcIso("2026-11-02T21:00:00Z")).toBe("2026-11-02T21:00:00.000Z");
    expect(toUtcIso(1793653200)).toBe(new Date(1793653200 * 1000).toISOString());
  });

  it("toUtcIso refuses times without a timezone", () => {
    expect(toUtcIso("2026-11-02 18:00")).toBeNull();
    expect(toUtcIso("not a date")).toBeNull();
    expect(toUtcIso("")).toBeNull();
  });
});
