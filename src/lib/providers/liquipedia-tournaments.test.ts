import { describe, expect, it } from "vitest";
import { inYearWindow, pickTournamentTitle, tournamentSearchQuery } from "./liquipedia-tournaments";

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
