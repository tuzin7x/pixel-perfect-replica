import {describe,expect,it} from "vitest";
import {getCatalogPrimaryPick} from "./catalog-primary-pick";
import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";

function report(overrides:Partial<CatalogGameAnalysis>={}):CatalogGameAnalysis {
  return {
    marketId:"m1",status:"analyzed",team1Matches:10,team1Wins:7,
    team2Matches:10,team2Wins:3,
    team1Id:"a",team2Id:"b",
    h2h:{total:0,team1Wins:0,team2Wins:0},
    source:"PandaScore historical series",explanation:"Resultados históricos.",
    assessment:{
      probability1:.536,probability2:.464,
      kind:"exploratory_form",evidenceCount:2,confidence:"baixa",summary:"",
      botViews:[{mode:"ai",label:"CS2 Intelligence AI",side:"team1",evidence:[]}],
    },...overrides,
  };
}
describe("compact catalog bot pick",()=>{
  it("presents one AI prediction with its exploratory label",()=>{
    expect(getCatalogPrimaryPick(report())).toEqual({
      team:"team1",mode:"ai",label:"CS2 Intelligence AI",percent:53.6,exploratory:true,
    });
  });
  it("only displays the single AI prediction",()=>{
    const r=report();
    r.assessment!.botViews[0]!.side="team2";
    expect(getCatalogPrimaryPick(r)?.mode).toBe("ai");
    expect(getCatalogPrimaryPick(r)?.percent).toBe(46.4);
  });
  it("never converts a near 50/50 assessment with no selection into a pick",()=>{
    const r=report();
    r.assessment!.botViews.forEach(bot=>{bot.side=null;});
    expect(getCatalogPrimaryPick(r)).toBeNull();
  });
  it("accepts low-confidence limited/unlinked opinions but not missing or started data",()=>{
    expect(getCatalogPrimaryPick(undefined)).toBeNull();
    expect(getCatalogPrimaryPick(report({status:"limited"}))?.team).toBe("team1");
    expect(getCatalogPrimaryPick(report({status:"unlinked"}))?.team).toBe("team1");
    expect(getCatalogPrimaryPick(report({status:"started"}))).toBeNull();
    expect(getCatalogPrimaryPick(report({assessment:null}))).toBeNull();
  });
  it("never shows a percentage for a preliminary (1–2 series) lean",()=>{
    const r=report();r.assessment!.kind="preliminary";
    expect(getCatalogPrimaryPick(r)).toMatchObject({team:"team1",percent:null,exploratory:true});
  });
});
