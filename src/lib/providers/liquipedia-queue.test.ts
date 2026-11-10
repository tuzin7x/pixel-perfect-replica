/**
 * Map coverage (Analista Esportivo v1, 2026-11-10: 44 of 78 next-24h teams had
 * >= 8 Liquipedia maps). Which tournaments are searched first and which pages
 * are read first, aimed at the teams that play next. Pure rules; no network.
 */
import { describe, expect, it } from "vitest";
import * as lt from "./liquipedia-tournaments";
import { teamKeyNoDotSuffix } from "@/lib/team-key";

const NOW = Date.parse("2026-11-10T15:00:00Z"), H = 3600_000, iso = (t: number) => new Date(t).toISOString();
const cand = (name: string, tier: string, o: Partial<lt.LinkCandidate> = {}): lt.LinkCandidate => ({ name, tier, market: false, lastAt: 0, ...o });

describe("pickLinkCandidates: tournaments of the teams that play next", () => {
  it("searches first the never-searched events where next-48h teams have recent series, most teams first", () => {
    const names = [
      cand("Big S Event 2026", "S", { lastAt: NOW - 2 * 24 * H }),
      cand("Market C Cup 2026", "C", { market: true, lastAt: NOW - 24 * H }),
      cand("ESEA Advanced Europe season 58 2026", "D", { lastAt: NOW - 40 * 24 * H, upcomingTeams: 15 }),
      cand("Exort Fiesta Season 3 2026", "D", { lastAt: NOW - 20 * 24 * H, upcomingTeams: 5 }),
      cand("Playing Tomorrow Cup 2026", "D", { nextAt: NOW + 20 * H, lastAt: NOW + 20 * H }),
    ];
    expect(lt.pickLinkCandidates(names, [], NOW, 10).map((c) => c.name)).toEqual([
      // A fixture in the next 48h still goes first (criterion LAN/online of the next games).
      "Playing Tomorrow Cup 2026",
      "ESEA Advanced Europe season 58 2026", "Exort Fiesta Season 3 2026",
      // Then the old order: Polymarket market, tier, recency.
      "Market C Cup 2026", "Big S Event 2026",
    ]);
  });

  it("keeps the old order when no candidate carries upcoming teams", () => {
    const names = [cand("Big S Event 2026", "S"), cand("Market C Cup 2026", "C", { market: true }), cand("Plain D Cup 2026", "D")];
    expect(lt.pickLinkCandidates(names, [], NOW, 10).map((c) => c.name)).toEqual(["Market C Cup 2026", "Big S Event 2026", "Plain D Cup 2026"]);
  });
});

describe("content queue: pages of our tournaments first", () => {
  const link = (pandascore_name: string, liquipedia_title: string | null): lt.LinkRow => ({ pandascore_name, liquipedia_title, searched_at: iso(NOW - H) });
  const names = [
    cand("Elisa Open Suomi Season 14 2026", "D", { nextAt: NOW + 30 * H, lastAt: NOW + 30 * H }),
    cand("European Pro League Season 10 2026", "D", { nextAt: NOW + 3 * H, lastAt: NOW + 3 * H }),
    cand("United21 Season 57 2026", "D", { lastAt: NOW - 30 * 24 * H, upcomingTeams: 3 }),
    cand("Old B Event 2026", "B", { lastAt: NOW - 60 * 24 * H }),
    cand("Unlinked Cup 2026", "C", { nextAt: NOW + H }),
    cand("CCT Europe Series #13 2026", "C", { nextAt: NOW + 2 * H }),
  ];
  const linked = [
    link("Elisa Open Suomi Season 14 2026", "Elisa/Open Suomi/Season 14"), link("European Pro League Season 10 2026", "European Pro League/Series 10"),
    link("United21 Season 57 2026", "United21/Season 57"), link("Old B Event 2026", "Old B Event/2026"), link("Unlinked Cup 2026", null),
    // A link that fails the current rules (edition number) gives no priority.
    link("CCT Europe Series #13 2026", "CCT/2026/Europe/Series 2"),
  ];

  it("ranks the linked titles: next-48h fixtures (soonest first), then upcoming teams, then recency", () => {
    expect([...lt.linkedTitleRank(names, linked, NOW)]).toEqual([
      ["European Pro League/Series 10", 0], ["Elisa/Open Suomi/Season 14", 1], ["United21/Season 57", 2], ["Old B Event/2026", 3],
    ]);
  });

  it("reads never-read pages of our tournaments, ongoing events, the other never-read pages, our re-reads, then the other re-reads", () => {
    const rank = lt.linkedTitleRank(names, linked, NOW);
    const p = (title: string, tier: string, readHoursAgo: number | null): lt.QueuePage => ({ title, tier, last_fetched_at: readHoursAgo === null ? null : iso(NOW - readHoursAgo * H) });
    const pages = [
      p("S Category Event/2026", "S", 30), p("C Category Cup/2026/1", "C", null), p("C Category Cup/2026/2", "C", null),
      p("Ongoing Major/2026", "A", 1), p("Old B Event/2026", "B", 25), p("United21/Season 57", "D", null),
      p("Elisa/Open Suomi/Season 14/Group Stage", "D", null), p("European Pro League/Series 10/Play-In", "D", null),
      p("Elisa/Open Suomi/Season 14", "D", 21), p("B Category Event/2026", "B", null),
      // Repeated row (it came from two reads): kept once.
      p("European Pro League/Series 10/Play-In", "D", null),
    ];
    expect(lt.orderContentQueue(pages, rank, new Set(["Ongoing Major/2026"])).map((x) => x.title)).toEqual([
      "European Pro League/Series 10/Play-In", "Elisa/Open Suomi/Season 14/Group Stage", "United21/Season 57",
      "Ongoing Major/2026",
      // New pages (possible new maps) before any re-read, by tier.
      "B Category Event/2026", "C Category Cup/2026/1", "C Category Cup/2026/2",
      "Elisa/Open Suomi/Season 14", "Old B Event/2026",
      "S Category Event/2026",
    ]);
  });

  it("without links: ongoing first, then the never-read pages by tier, then the re-reads by tier", () => {
    const pages: lt.QueuePage[] = [
      { title: "C/2026", tier: "C", last_fetched_at: null }, { title: "S read/2026", tier: "S", last_fetched_at: iso(NOW - 30 * H) },
      { title: "S new/2026", tier: "S", last_fetched_at: null }, { title: "Live/2026", tier: "D", last_fetched_at: iso(NOW - H) },
    ];
    expect(lt.orderContentQueue(pages, new Map(), new Set(["Live/2026"])).map((x) => x.title)).toEqual(["Live/2026", "S new/2026", "C/2026", "S read/2026"]);
  });

  it("keeps two requests for content when never-read pages of our tournaments are waiting, else one", () => {
    expect(lt.linkSearchBudget(4, 0)).toBe(3);
    expect(lt.linkSearchBudget(4, 5)).toBe(2);
    expect(lt.linkSearchBudget(2, 5)).toBe(0);
    expect(lt.linkSearchBudget(8, 1)).toBe(6);
  });
});

describe("our team names keyed like Liquipedia names", () => {
  it("drops a trailing two-letter dot suffix and nothing else", () => {
    expect(teamKeyNoDotSuffix("KUUSAMO.gg")).toBe("kuusamo");
    expect(teamKeyNoDotSuffix("Sparta.ru")).toBe("sparta");
    expect(teamKeyNoDotSuffix("Team Vitality")).toBe("vitality");
    expect(teamKeyNoDotSuffix("B8.A")).toBe("b8a");
  });
});
