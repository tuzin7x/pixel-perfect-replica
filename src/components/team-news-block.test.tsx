import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { selectTeamNews, teamNewsState, newsForDossier, type TeamNewsRow } from "@/lib/engine/team-news";
import { TeamNewsBlock } from "./team-news-block";

/**
 * Analista Esportivo v1, critério 7 (2026-11-10): the news block showed
 * "indisponível" and items without a date. Every item now shows date, outlet,
 * title, link and the Liquipedia attribution; no item is an explicit empty state.
 */
const KICK = Date.parse("2026-11-10T18:00:00Z"), CHECKED = "2026-11-10T12:00:00.000Z";
const row = (o: Partial<TeamNewsRow>): TeamNewsRow => ({ team_name: "alfa", published_on: "2026-11-08", url: "https://www.hltv.org/news/1/a", title: "Alfa: we are ready",
  outlet: "hltv", author: "Striker", player: "ace", kind: "interview", language: null, page_title: "Sample Masters/2026",
  source_url: "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2", fetched_at: "2026-11-09T10:00:00.000Z", ...o });
const opts = { team1: "Alfa", team2: "Beta", key1: "alfa", key2: "beta", keyOf: (n: string) => n, kickoffMs: KICK, checkedAt: CHECKED };
const show = (news: Parameters<typeof TeamNewsBlock>[0]["news"]) => render(<TeamNewsBlock news={news} team1Name="Alfa" team2Name="Beta" tz="America/Sao_Paulo" />).container;

describe("bloco de notícias dos times", () => {
  it("shows each item with date, outlet, title, link and the Liquipedia attribution, newest first, inside the declared window", () => {
    const c = show(selectTeamNews([
      row({}),
      row({ team_name: "beta", published_on: "2026-11-09", url: "https://youtu.be/x", title: "Beta media day", outlet: null, kind: "video", author: null, player: null }),
      row({ team_name: "gama", url: "https://example.org/other", title: "Another team" }),
    ], opts));
    const items = [...c.querySelectorAll<HTMLElement>("[data-news-item]")];
    expect(items).toHaveLength(2);
    // Newest first; the civil date is shown as written (never shifted by the zone).
    expect(items.map((li) => li.querySelector("time")!.textContent)).toEqual(["09/11/2026", "08/11/2026"]);
    expect(items.map((li) => li.querySelector("time")!.getAttribute("datetime"))).toEqual(["2026-11-09", "2026-11-08"]);
    expect(items.map((li) => li.querySelector("[data-news-outlet]")!.textContent)).toEqual(["youtu.be", "HLTV.org"]);
    const links = items.map((li) => [...li.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]));
    expect(links[1]).toEqual([
      ["Alfa: we are ready", "https://www.hltv.org/news/1/a"],
      ["Liquipedia, CC BY-SA 3.0", "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2"],
    ]);
    expect(links[0]![0]).toEqual(["Beta media day", "https://youtu.be/x"]);
    expect(items[1]!.textContent).toContain("Alfa · entrevista · ace · por Striker");
    expect(items[1]!.textContent).toContain("página “Sample Masters/2026”");
    // Only the two teams of the game.
    expect(c.textContent).not.toContain("Another team");
    // Declared window and the fact line (source + date) of the block.
    expect(c.textContent).toContain("Janela: 30 dias antes do início do jogo (11/10/2026 a 10/11/2026)");
    const fact = c.querySelector("[data-fact='news'] [data-fact-source]")!;
    expect(fact.getAttribute("data-fact-source")).toContain("Liquipedia, CC BY-SA 3.0");
    expect(fact.getAttribute("data-fact-date")).toMatch(/consultado em 10 de nov/);
    for (const a of c.querySelectorAll("a")) expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("is an explicit empty state without items, never a generic 'indisponível'", () => {
    const c = show(selectTeamNews([], opts));
    expect(c.querySelector("[data-news-status]")!.getAttribute("data-news-status")).toBe("empty");
    expect(c.querySelector("[data-news-empty]")!.textContent).toContain("Nenhuma notícia ou entrevista de Alfa ou Beta nas páginas de torneio da Liquipedia nesta janela");
    expect(c.querySelectorAll("[data-news-item]")).toHaveLength(0);
    expect(c.textContent).toContain("11/10/2026 a 10/11/2026");
    expect(c.textContent?.toLowerCase()).not.toContain("indisponível");
  });

  it("says when the list is still loading or could not be read", () => {
    const loading = show(teamNewsState("loading", KICK, CHECKED));
    expect(loading.querySelector("[role='status']")!.textContent).toContain("Carregando notícias");
    const failed = show(teamNewsState("error", KICK, CHECKED));
    expect(failed.querySelector("[role='alert']")!.textContent).toContain("Não foi possível ler as notícias agora");
    expect(failed.textContent?.toLowerCase()).not.toContain("indisponível");
  });

  it("the match page shows the server answer, a loading or error state meanwhile, and nothing for a fixture without a pre-game reading", () => {
    const answer = { teamNews: selectTeamNews([row({})], opts) };
    expect(newsForDossier({ data: answer, isError: false, isPending: false }, KICK, CHECKED)).toBe(answer.teamNews);
    expect(newsForDossier({ data: undefined, isError: false, isPending: true }, KICK, CHECKED)?.status).toBe("loading");
    expect(newsForDossier({ data: undefined, isError: true, isPending: false }, KICK, CHECKED)?.status).toBe("error");
    expect(newsForDossier({ data: null, isError: false, isPending: false }, KICK, CHECKED)).toBeUndefined();
  });
});
