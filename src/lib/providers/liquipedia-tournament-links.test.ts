/**
 * Analista Esportivo v1 (2026-11-09), D2 + criterion 3: Liquipedia tournament
 * links must carry the same edition number, numbered leagues titled without a
 * year must link, and tournaments playing in the next 48h go first.
 * Titles below are real: search results stored in `liquipedia_tournament_links`
 * and pages stored in `liquipedia_map_pages` (SELECT, 2026-11-09 ~19h30 UTC).
 */
import { describe, expect, it } from "vitest";
import * as lt from "./liquipedia-tournaments";

const { pickTournamentTitle, tournamentSearchQuery, pickLinkCandidates } = lt;
const NOW = Date.parse("2026-11-09T19:30:00Z");
const H = 3600_000;
const series = (region: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `CCT/2026/${region}/Series ${from + i}`);
const cand = (name: string, tier: string, o: Partial<lt.LinkCandidate> = {}): lt.LinkCandidate => ({ name, tier, market: false, lastAt: 0, ...o });
/** The 10 titles stored as candidates of the wrong link (search of 2026-11-09 15:07 UTC). */
const BAD_LINK_CANDIDATES = ["CCT/2026/Europe/Series 2", "CCT/2026/Europe/Series 11", "CCT/2026/Europe/Series 12", "CCT/2026/Europe/Series 7",
  "CCT/2026/Europe/Series 5", "CCT/2026/Europe/Series 8", "CCT/2026/Europe/Series 4", "CCT/2026/Europe/Series 3", "CCT/2026/Europe/Series 9", "CCT/2026/Europe/Series 1"];

describe("D2: edition numbers must match exactly", () => {
  it("CCT Europe Series #13 / #14 never link to Series 1..12", () => {
    expect(pickTournamentTitle("CCT Europe Series #13 2026", BAD_LINK_CANDIDATES)).toBeNull();
    expect(pickTournamentTitle("CCT Europe Series #13 2026", series("Europe", 1, 12))).toBeNull();
    expect(pickTournamentTitle("CCT Europe Series #14 2026", series("Europe", 1, 12))).toBeNull();
  });
  it("links the same edition of the same year, the event root before its subpages", () => {
    const all = [...series("Europe", 1, 14), "CCT/2026/Europe/Series 14/Playoffs", "CCT/2025/Europe/Series 13", "CCT/2026/Europe/Series 13/Qualifier/1"];
    expect(pickTournamentTitle("CCT Europe Series #13 2026", all)).toBe("CCT/2026/Europe/Series 13");
    expect(pickTournamentTitle("CCT Europe Series #14 2026", all)).toBe("CCT/2026/Europe/Series 14");
    expect(pickTournamentTitle("CCT South America Series 8 2026",
      ["CCT/2026/South America/Series 7", "CCT/2025/South America/Series 8", "CCT/2026/Europe/Series 8", "CCT/2026/South America/Series 8"]))
      .toBe("CCT/2026/South America/Series 8");
  });
  it("links numbered leagues that Liquipedia titles without the year", () => {
    const stored = ["NODWIN Gaming/Clutch Series/13", "NODWIN Gaming/Clutch Series/14", "NODWIN Gaming/Clutch Series/14/Play-In",
      "Stake Ranked/Episode 5", "Stake Ranked/Episode 5/Qualifier", "Stake Ranked/Episode 6",
      "ESL/Challenger League/Season 52/Europe", "ESL/Challenger League/Season 52/Europe/Cup 11", "ESL/Challenger League/Season 52/North America/Cup 1"];
    expect(pickTournamentTitle("NODWIN Clutch Series Season 14 2026", stored)).toBe("NODWIN Gaming/Clutch Series/14");
    expect(pickTournamentTitle("Stake Ranked Episode 5 2026", stored)).toBe("Stake Ranked/Episode 5");
    expect(pickTournamentTitle("Stake Ranked Episode 6 2026", stored)).toBe("Stake Ranked/Episode 6");
    expect(pickTournamentTitle("ESL Challenger League Europe Cup #11 season 52 2026", stored)).toBe("ESL/Challenger League/Season 52/Europe/Cup 11");
  });
  it("never links a hub, a yearless page without an edition, another stage or a qualifier", () => {
    expect(pickTournamentTitle("NODWIN Clutch Series Season 14 2026", ["NODWIN Gaming/Clutch Series"])).toBeNull();
    expect(pickTournamentTitle("BLAST Premier World Final 2026", ["BLAST/Premier/World Final"])).toBeNull();
    expect(pickTournamentTitle("IEM Cologne Major 2026", ["Intel Extreme Masters/2026/Cologne/Stage 1"])).toBeNull();
    expect(pickTournamentTitle("Esports World Cup 2026", ["Esports World Cup/2026/Qualifier"])).toBeNull();
    expect(pickTournamentTitle("ESL Challenger League Europe Cup #11 season 52 2026", ["ESL/Challenger League/Season 52/Europe"])).toBeNull();
  });
  it("never links another region, series type, city or a qualifier to the main event (real stored titles)", () => {
    // All four were accepted by the old >= 80% word rule against the 338 stored root titles.
    const stored = ["ESL/Challenger League/Season 52/North America/Cup 3", "ESL/Challenger League/Season 52/South America/Cup 3",
      "CCT/2026/South America/Challengers 4", "PGL/2027/Łódź/Qualifier/Open/1", "CCT/2026/Europe/Series 2"];
    expect(pickTournamentTitle("ESL Challenger League Europe Cup #3 season 52 2026", stored)).toBeNull();
    expect(pickTournamentTitle("ESL Challenger League South America Cup #3 season 52 2026", stored)).toBe("ESL/Challenger League/Season 52/South America/Cup 3");
    expect(pickTournamentTitle("CCT South America Series 4 2026", stored)).toBeNull();
    expect(pickTournamentTitle("PGL Bucharest Open Qualifier #1 2027", stored)).toBeNull();
    expect(pickTournamentTitle("CCT Europe Closed Qualifier: Series #2 2026", stored)).toBeNull();
    expect(pickTournamentTitle("Stake Ranked Episode 6: Open Qualifier 2026", ["Stake Ranked/Episode 6", "Stake Ranked/Episode 6/Qualifier/Open"]))
      .toBe("Stake Ranked/Episode 6/Qualifier/Open");
    // Two different pages fit equally well: ambiguous, no link (the old rule took the first one).
    expect(pickTournamentTitle("PGL Masters Bucharest 2026", ["PGL/2026/Bucharest", "PGL/2026/Masters"])).toBeNull();
    expect(pickTournamentTitle("BLAST Rivals 2026", ["BLAST/Rivals/2026/Spring", "BLAST/Rivals/2026/Fall"])).toBeNull();
    // Accents do not split words.
    expect(pickTournamentTitle("IEM Krakow 2026", ["Intel Extreme Masters/2026/Kraków"])).toBe("Intel Extreme Masters/2026/Kraków");
    expect(tournamentSearchQuery("Gamers Club Liga Série A October 2026")).toBe("intitle:2026 gamers club liga serie a october");
  });
  it("searches with the edition number in the title (the year stays a plain word)", () => {
    expect(tournamentSearchQuery("IEM Beijing 2026")).toBe("intitle:2026 intel extreme masters beijing");
    expect(tournamentSearchQuery("CCT Europe Series #13 2026")).toBe("intitle:13 cct europe series 2026");
    expect(tournamentSearchQuery("NODWIN Clutch Series Season 14 2026")).toBe("intitle:14 nodwin clutch series 2026");
    expect(tournamentSearchQuery("ESL Challenger League Europe Cup #11 season 52 2026")).toBe("intitle:11 esl challenger league europe cup 52 2026");
  });
  it("reads edition numbers, never years or digits glued to a name", () => {
    expect(lt.editionNumbers("CCT Europe Series #13 2026")).toEqual([13]);
    expect(lt.editionNumbers("ESL Challenger League Europe Cup #11 season 52 2026")).toEqual([11, 52]);
    expect(lt.editionNumbers("Dust2.dk Ligaen Season 33 2026")).toEqual([33]);
    expect(lt.editionNumbers("United21 Season 58 2026")).toEqual([58]);
    expect(lt.editionNumbers("5EPLAY/Pro League/2026/Season 3")).toEqual([3]);
    expect(lt.editionNumbers("C-Tier Tournaments/2026 Q4")).toEqual([]);
    expect(lt.editionNumbers("Counter-Strike 2 Major Championship 2026")).toEqual([]);
    expect(lt.editionNumbers("IEM Cologne Major 2026")).toEqual([]);
  });
  it("stored links are re-checked with the current rules", () => {
    expect(lt.linkStillValid("CCT Europe Series #13 2026", "CCT/2026/Europe/Series 2")).toBe(false);
    expect(lt.linkStillValid("PGL Masters Bucharest 2026", "PGL/2026/Masters")).toBe(true);
    expect(lt.linkStillValid("IEM Beijing 2026", "Intel Extreme Masters/2026/Beijing")).toBe(true);
    expect(lt.linkStillValid("BLAST Rivals Fall 2026", "BLAST/Rivals/2026/Fall")).toBe(true);
    expect(lt.linkStillValid("BLAST Rivals Fall 2026", null)).toBe(false);
  });
});

describe("criterion 3: tournaments of the next 48h first", () => {
  it("searches them first (soonest first), including a link that fails the rules and a C/D retry", () => {
    const linked: lt.LinkRow[] = [
      { pandascore_name: "CCT Europe Series #13 2026", liquipedia_title: "CCT/2026/Europe/Series 2", searched_at: "2026-11-09T15:07:07Z" },
      // D without a market searched 31 h ago: normally waits 7 days, but it plays tomorrow.
      { pandascore_name: "Dust2.dk Ligaen Season 33 2026", liquipedia_title: null, searched_at: "2026-11-08T12:00:00Z" },
      // Searched 4.5 h ago: waits the 12 h retry even when it plays soon.
      { pandascore_name: "United21 Season 58 2026", liquipedia_title: null, searched_at: "2026-11-09T15:00:00Z" },
    ];
    const names = [
      cand("Old S event", "S", { lastAt: NOW - 30 * 24 * H }),
      cand("Old C market", "C", { market: true }),
      cand("ESEA Advanced Europe season 59 2026", "D", { nextAt: NOW + 22 * H }),
      cand("CCT Europe Series #13 2026", "C", { nextAt: NOW + 17 * H }),
      cand("Dust2.dk Ligaen Season 33 2026", "D", { nextAt: NOW + 30 * H }),
      cand("United21 Season 58 2026", "D", { nextAt: NOW + 2 * H }),
      cand("Next week D", "D", { nextAt: NOW + 72 * H }),
    ];
    expect(pickLinkCandidates(names, linked, NOW, 10).map((x) => x.name)).toEqual([
      "CCT Europe Series #13 2026", "ESEA Advanced Europe season 59 2026", "Dust2.dk Ligaen Season 33 2026",
      "Old C market", "Old S event", "Next week D"]);
    expect(pickLinkCandidates(names, linked, NOW, 2).map((x) => x.name)).toEqual(["CCT Europe Series #13 2026", "ESEA Advanced Europe season 59 2026"]);
  });
  it("links numbered events from stored titles without a request, replacing an invalid link", () => {
    const stored = ["NODWIN Gaming/Clutch Series/14", "Stake Ranked/Episode 5", "Intel Extreme Masters/2026/Beijing", "CCT/2026/Europe/Series 11"];
    const linked: lt.LinkRow[] = [{ pandascore_name: "CCT Europe Series #13 2026", liquipedia_title: "CCT/2026/Europe/Series 2",
      searched_at: "2026-11-09T15:07:07Z", candidates: [...BAD_LINK_CANDIDATES, "CCT/2026/Europe/Series 13"] }];
    const names = [
      cand("IEM Beijing 2026", "S"),
      cand("Stake Ranked Episode 5 2026", "B"),
      cand("ESEA Advanced Europe season 59 2026", "D", { nextAt: NOW + 22 * H }),
      cand("CCT Europe Series #13 2026", "C", { nextAt: NOW + 17 * H }),
      cand("NODWIN Clutch Series Season 14 2026", "D", { nextAt: NOW + 14 * H }),
    ];
    expect(lt.localTournamentLinks(names, linked, stored, NOW, 10)).toEqual([
      { name: "NODWIN Clutch Series Season 14 2026", tier: "D", title: "NODWIN Gaming/Clutch Series/14", from: null },
      { name: "CCT Europe Series #13 2026", tier: "C", title: "CCT/2026/Europe/Series 13", from: "CCT/2026/Europe/Series 2" },
      { name: "Stake Ranked Episode 5 2026", tier: "B", title: "Stake Ranked/Episode 5", from: null },
    ]);
    expect(lt.localTournamentLinks(names, linked, stored, NOW, 1).map((l) => l.name)).toEqual(["NODWIN Clutch Series Season 14 2026"]);
  });
  it("reads the venue of tournaments playing soonest first and skips invalid links", () => {
    const links: lt.LinkedTournament[] = [
      { pandascore_name: "IEM Beijing 2026", liquipedia_title: "Intel Extreme Masters/2026/Beijing", tier: "s", searched_at: "2026-11-09T18:00:00Z" },
      { pandascore_name: "CCT Europe Series #13 2026", liquipedia_title: "CCT/2026/Europe/Series 2", tier: "c", searched_at: "2026-11-09T15:07:07Z" },
      { pandascore_name: "NODWIN Clutch Series Season 14 2026", liquipedia_title: "NODWIN Gaming/Clutch Series/14", tier: "d", searched_at: "2026-11-01T00:00:00Z" },
      { pandascore_name: "PGL Masters Bucharest 2026", liquipedia_title: "PGL/2026/Masters", tier: "a", searched_at: "2026-11-06T18:37:09Z" },
    ];
    const next = new Map([["NODWIN Clutch Series Season 14 2026", NOW + 14 * H], ["PGL Masters Bucharest 2026", NOW + 80 * H]]);
    expect(lt.linkedForEventType(links, next, NOW)).toEqual([
      { title: "NODWIN Gaming/Clutch Series/14", tier: "D" },
      { title: "Intel Extreme Masters/2026/Beijing", tier: "S" },
      { title: "PGL/2026/Masters", tier: "A" },
    ]);
  });
});
