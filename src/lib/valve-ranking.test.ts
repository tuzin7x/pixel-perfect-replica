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
