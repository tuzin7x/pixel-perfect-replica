import { describe, expect, it } from "vitest";
import { normalizeFirecrawlResults } from "./firecrawl";

describe("normalizeFirecrawlResults", () => {
  const fetchedAt = "2026-11-02T00:00:00.000Z";
  it("conserva somente resultados HTTPS externos permitidos", () => {
    const rows = normalizeFirecrawlResults({
      data: { web: [
        { url: "https://example.org/cs2", title: "CS2", description: "Notícia" },
        { url: "https://www.hltv.org/matches/1", title: "HLTV" },
        { url: "javascript:alert(1)", title: "Unsafe" },
        { title: "Sem URL" },
      ] },
    }, fetchedAt);
    expect(rows).toEqual([{ url: "https://example.org/cs2", title: "CS2", description: "Notícia", fetchedAt }]);
  });

  it("rejeita respostas ausentes, inválidas e subdomínios bloqueados", () => {
    expect(normalizeFirecrawlResults(null, fetchedAt)).toEqual([]);
    expect(normalizeFirecrawlResults({ data: { web: {} } }, fetchedAt)).toEqual([]);
    expect(normalizeFirecrawlResults({ data: { web: [{ url: "https://stats.hltv.org/" }] } }, fetchedAt)).toEqual([]);
  });
});
