import {describe,expect,it} from "vitest";
import {parseValveRankingDocument} from "./valve-ranking.server";
const markdown = [
"### Standings as of 2026_10_05<br />",
"| Standing | Points | Team Name | Roster | |",
"| :- | -: | :- | :- | :- |",
"| 1 | 2046 | Spirit | donk, magixx, sh1ro, tN1R, zont1x | [details](x) |",
"| 2 | 1931 | Legacy | arT, dumau, latto, n1ssim, try | [details](x) |",
"| 49 | 1318 | The MongolZ | 910, bLitz, DarkMeister, Techno, tikuak | [details](x) |",
].join("\n");
describe("official Valve standings parser",()=>{
  it("extracts published rank and points without inventing data",()=>{
    expect(parseValveRankingDocument(markdown)).toEqual([
      {position:1,points:2046,name:"Spirit",roster:["donk","magixx","sh1ro","tN1R","zont1x"]},
      {position:2,points:1931,name:"Legacy",roster:["arT","dumau","latto","n1ssim","try"]},
      {position:49,points:1318,name:"The MongolZ",roster:["910","bLitz","DarkMeister","Techno","tikuak"]},
    ]);
  });
  it("does not accept headings or nonnumeric placeholder rankings",()=>{
    expect(parseValveRankingDocument("| ?? | ? | Fake | | |")).toEqual([]);
  });
});

import { recentStandingsCandidates } from "./valve-ranking.server";
describe("recentStandingsCandidates (raw download, no API quota)", () => {
  it("lists the recent Mondays newest first, including Valve's real 2026-11-02 file", () => {
    const c = recentStandingsCandidates(Date.parse("2026-11-05T12:00:00Z"), 6).map((x) => x.filename);
    expect(c[0]).toBe("standings_global_2026_11_02.md");
    expect(c[1]).toBe("standings_global_2026_10_26.md");
    expect(c).toContain("standings_global_2026_10_05.md");
  });
  it("on a Monday starts with that same day and crosses the year boundary", () => {
    const c = recentStandingsCandidates(Date.parse("2026-01-05T08:00:00Z"), 3);
    expect(c.map((x) => x.filename)).toEqual(["standings_global_2026_01_05.md", "standings_global_2025_12_29.md", "standings_global_2025_12_22.md"]);
    expect(c[1]!.year).toBe("2025");
  });
});

// First lines of the real official file invitation/2026/standings_global_2026_11_02.md.
const REAL = "### Standings as of 2026_11_02<br />\n<br />\n\n| Standing | Points | Team Name            | Roster                                               |                                                                                                      |\n| :- | -: | :- | :- | :- |\n| 1        |   1960 | MOUZ                 | PR, Spinx, torzsi, xelex, xertioN                    | [details](details/2026_11_02/0001--mouz--pr-spinx-torzsi-xelex-xertion.md)                           |\n| 2        |   1922 | Vitality             | flameZ, jL, mezii, ropz, ZywOo                       | [details](details/2026_11_02/0002--vitality--flamez-jl-mezii-ropz-zywoo.md)                          |\n| 3        |   1912 | FURIA                | FalleN, KSCERATO, molodoy, YEKINDAR, yuurih          | [details](details/2026_11_02/0003--furia--fallen-kscerato-molodoy-yekindar-yuurih.md)                |\n| 4        |   1860 | Aurora               | Jimpphat, kyxsan, Wicadia, woxic, XANTARES           | [details](details/2026_11_02/0004--aurora--jimpphat-kyxsan-wicadia-woxic-xantares.md)                |\n| 5        |   1842 | Spirit               | donk, magixx, sh1ro, tN1R, zont1x                    | [details](details/2026_11_02/0005--spirit--donk-magixx-sh1ro-tn1r-zont1x.md)                         |\n| 6        |   1786 | BETBOOM              | Boombl4, d1Ledez, Magnojez, S1ren, zorte             | [details](details/2026_11_02/0006--betboom--boombl4-d1ledez-magnojez-s1ren-zorte.md)                 |\n| 7        |   1764 | Falcons              | karrigan, kyousuke, m0NESY, NiKo, TeSeS              | [details](details/2026_11_02/0007--falcons--karrigan-kyousuke-m0nesy-niko-teses.md)                  |\n| 8        |   1721 | FUT                  | cmtry, dem0n, dziugss, Krabeni, xfl0ud               | [details](details/2026_11_02/0008--fut--cmtry-dem0n-dziugss-krabeni-xfl0ud.md)                       |\n| 9        |   1662 | Legacy               | arT, dumau, latto, n1ssim, try                       | [details](details/2026_11_02/0009--legacy--art-dumau-latto-n1ssim-try.md)                            |\n| 10       |   1650 | Nemiga               | KaiR0N-, khaN, robo, syph0, Xant3r                   | [details](details/2026_11_02/0010--nemiga--kair0n--khan-robo-syph0-xant3r.md)                        |\n| 11       |   1616 | G2                   | HeavyGod, huNter-, MATYS, NertZ, r1nkle              | [details](details/2026_11_02/0011--g2--heavygod-hunter--matys-nertz-r1nkle.md)                       |\n| 12       |   1598 | 1win                 | ArtFr0st, Ax1Le, BELCHONOKK, fame, nafany            | [details](details/2026_11_02/0012--1win--artfr0st-ax1le-belchonokk-fame-nafany.md)                   |\n| 13       |   1589 | Natus Vincere        | Aleksib, b1t, iM, makazze, w0nderful                 | [details](details/2026_11_02/0013--natus_vincere--aleksib-b1t-im-makazze-w0nderful.md)               |\n| 14       |   1572 | Astralis             | jabbi, phzy, ryu, siuhy, Staehr                      | [details](details/2026_11_02/0014--astralis--jabbi-phzy-ryu-siuhy-staehr.md)                         |\n| 15       |   1564 | Ninjas in Pyjamas    | adamb, Krimbo, sjuush, stavn, xKacpersky             | [details](details/2026_11_02/0015--ninjas_in_pyjamas--adamb-krimbo-sjuush-stavn-xkacpersky.md)       |\n| 16       |   1560 | PARIVISION           | FL1T, HObbit, Jame, xiELO, zweih                     | [details](details/2026_11_02/0016--parivision--fl1t-hobbit-jame-xielo-zweih.md)                      |\n| 17       |   1554 | The MongolZ          | 910, bLitz, cobrazera, nin9, Techno                  | [details](details/2026_11_02/0017--the_mongolz--910-blitz-cobrazera-nin9-techno.md)                  |\n| 18       |   1548 | HEROIC               | Brollan, Chr1zN, MartinezSa, nilo, susp              | [details](details/2026_11_02/0018--heroic--brollan-chr1zn-martinezsa-nilo-susp.md)                   |\n| 19       |   1546 | MIBR                 | insani, LNZ, nqz, tomaszin, venomzera                | [details](details/2026_11_02/0019--mibr--insani-lnz-nqz-tomaszin-venomzera.md)                       |\n| 20       |   1539 | FaZe                 | frozen, JBOEN, jcobbb, Neityu, Twistzz               | [details](details/2026_11_02/0020--faze--frozen-jboen-jcobbb-neityu-twistzz.md)                      |\n| 21       |   1528 | Liquid               | EliGE, Jorko, JT, malbsMd, NAF                       | [details](details/2026_11_02/0021--liquid--elige-jorko-jt-malbsmd-naf.md)                            |\n| 22       |   1513 | Eternal Fire         | jottAAA, Kvem, MisteM, regali, soulfly               | [details](details/2026_11_02/0022--eternal_fire--jottaaa-kvem-mistem-regali-soulfly.md)              |\n| 23       |   1511 | 100 Thieves          | device, Gizmy, poiii, rain, sirah                    | [details](details/2026_11_02/0023--100_thieves--device-gizmy-poiii-rain-sirah.md)                    |\n| 24       |   1490 | 9z                   | dgt, HUASOPEEK, luchov, max, meyern                  | [details](details/2026_11_02/0024--9z--dgt-huasopeek-luchov-max-meyern.md)                           |\n| 25       |   1489 | M80                  | JBa, Lake, s1n, slaxz-, Swisher                      | [details](details/2026_11_02/0025--m80--jba-lake-s1n-slaxz--swisher.md)                              |";
describe("parser on the real Valve file format", () => {
  it("reads position, points, team and roster", () => {
    const t = parseValveRankingDocument(REAL);
    expect(t[0]).toMatchObject({ position: 1, points: 1960, name: "MOUZ" });
    expect(t[0]!.roster).toContain("torzsi");
    expect(t.length).toBeGreaterThanOrEqual(20);
  });
});
