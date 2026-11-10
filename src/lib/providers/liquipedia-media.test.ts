import { describe, expect, it } from "vitest";
import { mediaDate, parseExternalMediaLinks, plainText, teamIcons } from "./liquipedia-media";

// Shape of the "Additional Content" section of a Liquipedia CS tournament page
// (entries next to a team icon; Analista Esportivo v1, 2026-11-10).
const PAGE = `{{Infobox league
|name=Sample Masters 2026
|type=Offline
}}
==Results==
{{Bracket|Bracket/8|id=abc
|R1M1={{Match
    |opponent1={{TeamOpponent|vitality}}|opponent2={{TeamOpponent|falcons}}
    |date=November 8, 2026 - 14:00 {{Abbr/CET}}
    |map1={{Map|map=Mirage|score1=13|score2=9|finished=true}}
}}
}}
==Additional Content==
===Interviews===
*{{TeamIcon|vitality}} {{ExternalMediaLink|date=2026-11-08|link=https://www.hltv.org/news/40001/apex-we-were-ready|title=apEX: "We were ready"|by=Striker|of=hltv|player=apEX|type=interview}}
*{{TeamIcon|falcons}} {{ExternalMediaLink|date=2026-11-07|link=https://www.youtube.com/watch?v=abc123|title=NiKo on the ''new'' roster {{!}} Media day|of=youtube|player=NiKo|type=video|language=en}}
*{{TeamIcon|vitality}}{{TeamIcon|falcons}} {{ExternalMediaLink|date=2026-11-06|link=https://example.org/preview|title=Final preview|by=[[User:Ana|Ana]]|type=article}}
*{{ExternalMediaLink|date=2026-11-05|link=https://example.org/general|title=Talent announcement|of=esl}}
*{{TeamIcon|mouz}} {{ExternalMediaLink|date=08/11/2026|link=https://example.org/bad-date|title=Bad date}}
*{{TeamIcon|mouz}} {{ExternalMediaLink|date=2026-02-30|link=https://example.org/no-such-day|title=No such day}}
*{{TeamIcon|mouz}} {{ExternalMediaLink|date=2026-11-04|link=javascript:alert(1)|title=Bad link}}
*{{TeamIcon|mouz}} {{ExternalMediaLink|date=2026-11-04|link=https://example.org/no-title|title=}}
<!-- *{{TeamIcon|mouz}} {{ExternalMediaLink|date=2026-11-03|link=https://example.org/commented|title=Commented out}} -->
*{{TeamIcon|vitality}} {{ExternalMediaLink|date=2026-11-08|link=https://www.hltv.org/news/40001/apex-we-were-ready|title=apEX: "We were ready"|by=Striker|of=hltv|player=apEX|type=interview}}
==={{TeamIcon|spirit}} Team Spirit===
*{{ExternalMediaLink|date=2026-11-02|link=https://example.org/spirit|title=donk: «мы готовы»|translatedtitle=donk: "we are ready"|of=cybersport|language=ru|type=Interview}}
===Other===
*{{ExternalMediaLink|date=2026-11-01|link=https://example.org/other|title=Venue tour}}
`;

describe("parseExternalMediaLinks", () => {
  const items = parseExternalMediaLinks(PAGE);

  it("reads date, link, title, outlet, author, player and type of each entry next to a team icon", () => {
    expect(items[0]).toEqual({ date: "2026-11-08", url: "https://www.hltv.org/news/40001/apex-we-were-ready", title: 'apEX: "We were ready"',
      outlet: "hltv", author: "Striker", player: "apEX", kind: "interview", language: null, teams: ["vitality"] });
    expect(items[1]).toMatchObject({ date: "2026-11-07", title: "NiKo on the new roster | Media day", outlet: "youtube", kind: "video", language: "en", teams: ["falcons"] });
  });

  it("attributes an entry to every team icon of its line, to the team heading above it, or to no team", () => {
    const by = (u: string) => items.find((i) => i.url.endsWith(u))!;
    expect(by("/preview")).toMatchObject({ teams: ["vitality", "falcons"], author: "Ana", outlet: null });
    expect(by("/general").teams).toEqual([]);
    expect(by("/spirit")).toMatchObject({ teams: ["spirit"], kind: "interview", language: "ru", title: 'donk: «мы готовы» [donk: "we are ready"]' });
    // An icon-less heading ends the team context.
    expect(by("/other").teams).toEqual([]);
  });

  it("skips entries without a real ISO date, an http(s) link or a title, commented entries and exact repeats", () => {
    expect(items.map((i) => i.url)).toEqual([
      "https://www.hltv.org/news/40001/apex-we-were-ready", "https://www.youtube.com/watch?v=abc123", "https://example.org/preview",
      "https://example.org/general", "https://example.org/spirit", "https://example.org/other",
    ]);
  });

  it("returns nothing for a page without media entries", () => {
    expect(parseExternalMediaLinks("{{Infobox league|type=Online}}\n{{Match|opponent1={{TeamOpponent|a}}}}")).toEqual([]);
  });
});

describe("media helpers", () => {
  it("mediaDate accepts only real calendar dates in ISO order", () => {
    expect(mediaDate("2026-11-8")).toBe("2026-11-08");
    expect(mediaDate(" 2026-01-31 ")).toBe("2026-01-31");
    expect(mediaDate("2026-13-01")).toBeNull();
    expect(mediaDate("November 8, 2026")).toBeNull();
    expect(mediaDate(undefined)).toBeNull();
  });
  it("plainText strips wiki markup and caps the length", () => {
    expect(plainText("[[Team Vitality|Vitality]] &amp; ''friends'' <br/>", 80)).toBe("Vitality & friends");
    expect(plainText("x".repeat(50), 10)).toBe("x".repeat(9) + "…");
    expect(plainText("  ", 10)).toBeNull();
  });
  it("teamIcons reads the team template names in order, lower-case, without repeats", () => {
    expect(teamIcons("*{{TeamIcon|Vitality}} {{TeamShort|falcons}} {{TeamIcon|vitality}} {{TeamOpponent|x}} {{TeamIcon|tbd}}")).toEqual(["vitality", "falcons"]);
  });
});
