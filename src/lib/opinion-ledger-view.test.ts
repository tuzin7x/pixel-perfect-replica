import {describe,expect,it} from "vitest";
import {filterOpinions,moneyCell,NO_FILTERS,opinionStats,statsByKind,statusMatches,winrateSeries,type OpinionLite} from "./opinion-ledger-view";

const r=(id:string,over:Partial<OpinionLite>={}):OpinionLite=>({
  id,outcome:"pending",kind:"exploratory_form",format:"BO3",scheduledAt:"2026-11-03T12:00:00Z",settledAt:null,
  team1Name:"FURIA",team2Name:"Vitality",tournament:"IEM São Paulo",referenceOdds:null,...over,
});
const rows=[
  r("1",{outcome:"won",format:"BO1",settledAt:"2026-11-03T13:00:00Z"}),
  r("2",{outcome:"lost",kind:"recorded_model",settledAt:"2026-11-03T14:00:00Z",team1Name:"NAVI"}),
  r("3",{outcome:"void"}),
  r("4",{outcome:"abstained",kind:"neutral"}),
  r("5",{outcome:"won",format:"BO5",kind:"preliminary",settledAt:"2026-11-03T12:30:00Z",referenceOdds:1.8}),
  r("6",{scheduledAt:"2026-11-05T12:00:00Z"}),
];

describe("opinion ledger filters",()=>{
  it("combine format, kind, search and date range",()=>{
    expect(filterOpinions(rows,{...NO_FILTERS,format:"BO1"}).map(x=>x.id)).toEqual(["1"]);
    expect(filterOpinions(rows,{...NO_FILTERS,kind:"recorded_model"}).map(x=>x.id)).toEqual(["2"]);
    expect(filterOpinions(rows,{...NO_FILTERS,q:"navi"}).map(x=>x.id)).toEqual(["2"]);
    expect(filterOpinions(rows,{...NO_FILTERS,q:"sao paulo"}).length).toBe(6);
    expect(filterOpinions(rows,{...NO_FILTERS,from:"2026-11-04T00:00:00Z"}).map(x=>x.id)).toEqual(["6"]);
    expect(filterOpinions(rows,{...NO_FILTERS,format:"BO3",to:"2026-11-04T00:00:00Z"}).map(x=>x.id)).toEqual(["2","3","4"]);
  });
  it("status 'all' lists picks but keeps abstentions separate",()=>{
    expect(statusMatches("abstained","all")).toBe(false);
    expect(statusMatches("lost","all")).toBe(true);
    expect(statusMatches("abstained","abstained")).toBe(true);
  });
});

describe("opinion stats",()=>{
  it("winrate only over won+lost; losses are counted, never hidden",()=>{
    const s=opinionStats(rows);
    expect(s).toMatchObject({total:6,picks:5,won:2,lost:1,voids:1,pending:1,abstained:1,resolved:3});
    expect(s.winrate).toBeCloseTo(2/3);
  });
  it("reference odds without a stake never produce units or ROI",()=>{
    const s=opinionStats(rows);
    expect(s.withReferenceOdds).toBe(1);
    expect(s.priced).toBe(0);
    expect(s.units).toBeNull();
    expect(s.roi).toBeNull();
    expect(moneyCell({outcome:"won",referenceOdds:1.8})).toEqual({kind:"reference",odds:1.8});
    expect(moneyCell({outcome:"won",referenceOdds:null})).toEqual({kind:"none"});
  });
  it("units/ROI only with both odd and stake fixed before the game",()=>{
    const s=opinionStats([r("a",{outcome:"won",referenceOdds:2,stake:1}),r("b",{outcome:"lost",referenceOdds:1.5,stake:1})]);
    expect(s).toMatchObject({priced:2,units:0});
    expect(s.roi).toBe(0);
    expect(moneyCell({outcome:"lost",referenceOdds:1.5,stake:2})).toEqual({kind:"units",units:-2});
    expect(moneyCell({outcome:"pending",referenceOdds:1.5,stake:2})).toEqual({kind:"reference",odds:1.5});
  });
  it("with no resolved pick the winrate is null, not 0%",()=>{
    expect(opinionStats([r("p")]).winrate).toBeNull();
  });
  it("splits stats per analysis kind with their own denominators",()=>{
    const k=statsByKind(rows);
    expect(k.map(x=>[x.kind,x.stats.resolved])).toEqual([["recorded_model",1],["moderate",0],["exploratory_form",1],["preliminary",1]]);
    expect(k[0]!.stats.winrate).toBe(0);
  });
});

describe("winrate series",()=>{
  it("is cumulative in settlement order and includes only resolved picks",()=>{
    expect(winrateSeries(rows).map(p=>[p.won,p.lost,p.winrate])).toEqual([[1,0,1],[2,0,1],[2,1,0.667]]);
    expect(winrateSeries([r("p")])).toEqual([]);
  });
});
