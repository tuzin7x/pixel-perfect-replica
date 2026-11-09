import { describe, expect, it } from "vitest";
import { enrichmentLog } from "./sync-enrichment-log";

describe("enrichment log", () => {
  it("keeps the Liquipedia result, cuts samples and turns failures into issues", () => {
    const r = enrichmentLog({
      liquipediaMaps: { status: "partial", message: "x", sample: "a".repeat(2000), issues: ["Vetos não gravados: 42501"] },
      valveArchive: { error: "timeout" }, teamAliases: { nameKey: 2 },
    });
    expect(String(r.liquipediaMaps?.["sample"]).length).toBe(600);
    expect(r.issues).toEqual(["Mapas Liquipedia (partial): x", "Mapas Liquipedia: Vetos não gravados: 42501", "Arquivo VRS: timeout"]);
    expect(r.teamAliases).toEqual({ nameKey: 2 });
  });
  it("is empty for feed-only runs", () => {
    expect(enrichmentLog({ fetched: 1 })).toEqual({ liquipediaMaps: null, valveArchive: null, teamAliases: null, issues: [] });
    expect(enrichmentLog({ liquipediaMaps: { error: "falha" } }).issues).toEqual(["Mapas Liquipedia: falha"]);
  });
});
