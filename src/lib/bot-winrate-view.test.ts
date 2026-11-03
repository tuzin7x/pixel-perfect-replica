import {describe,expect,it} from "vitest";
import {realPnlSeries,winrateOf,roiOf,oddsNote} from "./bot-winrate-view";

describe("Bot WinRate view rules",()=>{
  it("winrate counts resolved picks without odds; pending/void excluded",()=>{
    expect(winrateOf(3,1)).toBe(0.75);
    expect(winrateOf(0,0)).toBeNull();
  });
  it("ROI is unavailable without real stakes",()=>{
    expect(roiOf(0,0)).toBeNull();
    expect(roiOf(1.5,3)).toBe(0.5);
  });
  it("P&L curve uses only settled staked picks, in settlement order",()=>{
    const s=realPnlSeries([
      {outcome:"won",units:0,profit:0,resolvedAt:"2026-11-01T10:00:00Z"},      // 0u: ignored
      {outcome:"lost",units:1,profit:-1,resolvedAt:"2026-11-02T10:00:00Z"},
      {outcome:"won",units:1,profit:0.85,resolvedAt:"2026-11-01T12:00:00Z"},
      {outcome:"pending",units:1,profit:null,resolvedAt:null},
      {outcome:"void",units:1,profit:0,resolvedAt:"2026-11-02T11:00:00Z"},
    ]);
    expect(s).toEqual([{n:1,units:0.85},{n:2,units:-0.15}]);
  });
  it("no odd -> explicit 'não registrada'",()=>{
    expect(oddsNote(null,null)).toContain("não registrada");
    expect(oddsNote(1.85,"Polymarket CLOB")).toBe("Odd pré-jogo 1.85 · Polymarket CLOB");
  });
});
