import { describe, expect, it } from "vitest";
import { newsKindLabel, outletLabel, selectTeamNews, teamNewsState, teamNewsWindow, TEAM_NEWS_MAX_ITEMS, TEAM_NEWS_WINDOW_DAYS, type TeamNewsRow } from "./team-news";
import { liquipediaTeamKey, teamKey } from "@/lib/team-key";

const KICK = Date.parse("2026-11-10T18:00:00Z");
const row = (o: Partial<TeamNewsRow>): TeamNewsRow => ({ team_name: "vitality", published_on: "2026-11-08", url: "https://www.hltv.org/news/1/a", title: "apEX: ready",
  outlet: "hltv", author: "Striker", player: "apEX", kind: "interview", language: null, page_title: "Sample/2026",
  source_url: "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2", fetched_at: "2026-11-09T10:00:00.000Z", ...o });
// Same identity path as the map stats: alias first, plain normalised name as fallback.
const ALIAS: Record<string, string> = { vitality: "vitality", "team falcons": "falcons", falcons: "falcons", mouz: "mouz" };
const keyOf = (n: string) => ALIAS[n] ?? n.replace(/[^a-z0-9]/g, "");
const opts = { team1: "Vitality", team2: "Team Falcons", key1: "vitality", key2: "falcons", keyOf, kickoffMs: KICK, checkedAt: "2026-11-10T12:00:00.000Z" };

describe("selectTeamNews", () => {
  it("declares a 30-day window ending on the kickoff day", () => {
    expect(TEAM_NEWS_WINDOW_DAYS).toBe(30);
    expect(teamNewsWindow(KICK)).toEqual({ from: "2026-10-11", to: "2026-11-10" });
  });

  it("keeps only the two teams of the fixture, inside the window, newest first, each with date, outlet, title, link and source page", () => {
    const news = selectTeamNews([
      row({}),
      row({ team_name: "falcons", published_on: "2026-11-09", url: "https://youtu.be/x", title: "NiKo media day", outlet: null, kind: "video", author: null, player: "NiKo" }),
      row({ team_name: "mouz", published_on: "2026-11-09", url: "https://example.org/mouz", title: "Another team" }),
      row({ published_on: "2026-10-10", url: "https://example.org/old", title: "One day before the window" }),
      row({ published_on: "2026-11-11", url: "https://example.org/after", title: "After the kickoff day" }),
      row({ published_on: "2026-10-11", url: "https://example.org/first", title: "First day of the window", kind: "weird-type" }),
      row({ team_name: "", url: "https://example.org/noteam", title: "No team icon" }),
      row({ url: "javascript:alert(1)", title: "Bad link" }),
    ], opts);
    expect(news.status).toBe("found");
    expect(news).toMatchObject({ windowDays: 30, from: "2026-10-11", to: "2026-11-10", total: 3, checkedAt: opts.checkedAt });
    expect(news.items.map((i) => [i.date, i.outlet, i.title, i.url, i.teamName, i.kind])).toEqual([
      ["2026-11-09", "youtu.be", "NiKo media day", "https://youtu.be/x", "Team Falcons", "vídeo"],
      ["2026-11-08", "HLTV.org", "apEX: ready", "https://www.hltv.org/news/1/a", "Vitality", "entrevista"],
      ["2026-10-11", "HLTV.org", "First day of the window", "https://example.org/first", "Vitality", null],
    ]);
    expect(news.items[1]).toMatchObject({ pageTitle: "Sample/2026", sourceUrl: "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2",
      fetchedAt: "2026-11-09T10:00:00.000Z", author: "Striker", player: "apEX" });
  });

  // Review 2026-11-10: an item next to {{TeamIcon|mibr.fe}} (women's roster) was shown for MIBR.
  it("never shows an item of the women's roster ('x.fe') for the team X, and shows it for the women's team", () => {
    const rows = [row({ team_name: "mibr.fe", url: "https://example.org/fe", title: "MIBR fe: title run" }),
      row({ team_name: "mibr", published_on: "2026-11-07", url: "https://example.org/men", title: "MIBR: roster move" })];
    const base = { ...opts, keyOf: liquipediaTeamKey, team2: "Imperial", key2: teamKey("Imperial") };
    const men = selectTeamNews(rows, { ...base, team1: "MIBR", key1: teamKey("MIBR") });
    expect(men.items.map((i) => [i.title, i.teamName])).toEqual([["MIBR: roster move", "MIBR"]]);
    expect(selectTeamNews(rows.slice(0, 1), { ...base, team1: "MIBR", key1: teamKey("MIBR") })).toMatchObject({ status: "empty", total: 0, items: [] });
    const women = selectTeamNews(rows, { ...base, team1: "MIBR fe", key1: teamKey("MIBR fe") });
    expect(women.items.map((i) => [i.title, i.teamName])).toEqual([["MIBR fe: title run", "MIBR fe"]]);
  });

  it("shows a link once: the most recently fetched row wins and a link of both teams names both", () => {
    const news = selectTeamNews([
      row({ title: "apEX: redy", fetched_at: "2026-11-08T10:00:00.000Z" }),
      row({ title: "apEX: ready", fetched_at: "2026-11-09T10:00:00.000Z", page_title: "Sample/2026/Playoffs" }),
      row({ url: "https://example.org/final", title: "Final preview", team_name: "vitality" }),
      row({ url: "https://example.org/final", title: "Final preview", team_name: "falcons" }),
    ], opts);
    expect(news.total).toBe(2);
    expect(news.items.find((i) => i.url.endsWith("/a"))).toMatchObject({ title: "apEX: ready", pageTitle: "Sample/2026/Playoffs" });
    expect(news.items.find((i) => i.url.endsWith("/final"))!.teamName).toBe("Vitality e Team Falcons");
  });

  it("caps the list and still reports how many items the window has", () => {
    const many = Array.from({ length: 20 }, (_, i) => row({ url: "https://example.org/n" + i, published_on: "2026-11-" + String(1 + (i % 9)).padStart(2, "0") }));
    const news = selectTeamNews(many, opts);
    expect(news.items).toHaveLength(TEAM_NEWS_MAX_ITEMS);
    expect(news.total).toBe(20);
    expect(news.items.map((i) => i.date)).toEqual([...news.items.map((i) => i.date)].sort().reverse());
  });

  it("is an explicit empty state when nothing matches (never a generic 'unavailable')", () => {
    expect(selectTeamNews([row({ team_name: "mouz" })], opts)).toMatchObject({ status: "empty", items: [], total: 0, from: "2026-10-11", to: "2026-11-10" });
    // Teams that cannot be told apart never get each other's items.
    expect(selectTeamNews([row({})], { ...opts, key2: "vitality" }).status).toBe("empty");
  });

  it("labels outlets and types in pt-BR and builds the loading / error states", () => {
    expect(outletLabel("hltv", "https://x.y")).toBe("HLTV.org");
    expect(outletLabel(null, "https://www.dust2.us/news/1")).toBe("dust2.us");
    expect(outletLabel("Some Blog", "https://x.y")).toBe("Some Blog");
    expect(newsKindLabel("Interview")).toBe("entrevista");
    expect(newsKindLabel("unknown")).toBeNull();
    expect(teamNewsState("loading", KICK, "2026-11-10T12:00:00.000Z")).toEqual({ status: "loading", windowDays: 30, from: "2026-10-11", to: "2026-11-10",
      items: [], total: 0, checkedAt: "2026-11-10T12:00:00.000Z" });
    expect(teamNewsState("error", NaN, "x")).toMatchObject({ status: "error", from: "", to: "" });
  });
});
