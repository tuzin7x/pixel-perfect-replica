import { describe, expect, it } from "vitest";
import { discoveryTierIndex, inYearWindow, parseInfoboxEventType, pickLinkCandidates, pickTournamentTitle, tournamentSearchQuery } from "./liquipedia-tournaments";

describe("liquipedia tournament targeting", () => {
  it("keeps only current/previous-year events", () => {
    expect(inYearWindow("Intel Extreme Masters/2026/Cologne", 2026)).toBe(true);
    expect(inYearWindow("PGL/2025/Austin", 2026)).toBe(true);
    expect(inYearWindow("PGL/2028/February", 2026)).toBe(false);
    expect(inYearWindow("World Electronic Sports Games/2016", 2026)).toBe(false);
    expect(inYearWindow("Esports World Cup", 2026)).toBe(false);
  });
  it("matches PandaScore names to Liquipedia titles", () => {
    const titles = ["Intel Extreme Masters/2026/Cologne", "Intel Extreme Masters/2026/Cologne/Stage 1", "Intel Extreme Masters/2025/Cologne", "BLAST/Premier/2026/Fall"];
    expect(pickTournamentTitle("IEM Cologne Major 2026", titles)).toBe("Intel Extreme Masters/2026/Cologne");
    expect(pickTournamentTitle("BLAST Rivals Fall 2026", titles)).toBeNull();
    expect(pickTournamentTitle("Esports World Cup 2026", ["Esports World Cup/2026", "Esports World Cup/2026/Qualifier"])).toBe("Esports World Cup/2026");
  });
  it("accepts hub titles fully contained in the name, never ones with an extra word", () => {
    expect(pickTournamentTitle("PGL Masters Bucharest 2026", ["Skriv", "PGL/2026/Masters", "PGL/2026/Masters/Europe/Open/2"])).toBe("PGL/2026/Masters");
    expect(pickTournamentTitle("BLAST Rivals Fall 2026", ["BLAST/Premier/2026/Fall"])).toBeNull();
    expect(pickTournamentTitle("IEM Beijing 2026", ["The MongolZ", "FURIA", "Intel Extreme Masters/2026/Beijing"])).toBe("Intel Extreme Masters/2026/Beijing");
  });
  it("builds a title-restricted search query", () => {
    expect(tournamentSearchQuery("IEM Beijing 2026")).toBe("intitle:2026 intel extreme masters beijing");
  });
});

describe("Liquipedia event type, tier rotation and link order", () => {
  it("reads |type= from the league infobox only", () => {
    expect(parseInfoboxEventType("{{Infobox league\n|name=X\n|type=Offline\n|tier=1\n}}\n==Groups==")).toBe("offline");
    expect(parseInfoboxEventType("{{Infobox league\n|type= Online <!-- x -->\n}}")).toBe("online");
    expect(parseInfoboxEventType("{{Infobox league\n|type=Online/Offline\n}}")).toBe("hybrid");
    expect(parseInfoboxEventType("{{Infobox league\n|name=X\n}}\n{{Other|type=Offline}}")).toBeNull();
    expect(parseInfoboxEventType("no infobox |type=Offline")).toBeNull();
  });
  it("rotates the discovery tier every slot", () => {
    const h = 3600_000;
    expect([0, 1, 2, 3, 4].map((i) => discoveryTierIndex(i * h, 4))).toEqual([0, 1, 2, 3, 0]);
  });
  it("searches never-seen names first, market events and higher tiers before others", () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    const c = (name: string, tier: string, market = false, lastAt = 0) => ({ name, tier, market, lastAt });
    const linked = [
      { pandascore_name: "old-b", liquipedia_title: null, searched_at: "2026-11-08T00:00:00Z" },
      { pandascore_name: "fresh-a", liquipedia_title: null, searched_at: "2026-11-09T06:00:00Z" },
      { pandascore_name: "done", liquipedia_title: "X/2026", searched_at: "2026-11-01T00:00:00Z" },
      { pandascore_name: "old-d", liquipedia_title: null, searched_at: "2026-11-07T00:00:00Z" },
    ];
    const out = pickLinkCandidates([c("old-b", "B"), c("fresh-a", "A"), c("done", "S"), c("old-d", "D"), c("new-d", "D", false, 5), c("new-c-mkt", "C", true), c("new-s", "S")], linked, now, 10);
    expect(out.map((x) => x.name)).toEqual(["new-c-mkt", "new-s", "new-d", "old-b"]);
  });
});
