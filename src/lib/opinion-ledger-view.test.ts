import {describe,expect,it} from "vitest";
import {filterOpinions,moneyCell,NO_FILTERS,opinionStats,statsByKind,statsByProbabilityBand,recordedOpinionProbability as readOpinionProbability,statusMatches,winrateSeries,type OpinionLite} from "./opinion-ledger-view";

const now=Date.parse("2026-11-05T12:00:00Z");
const recordedOpinionProbability=(row:Parameters<typeof readOpinionProbability>[0])=>readOpinionProbability(row,now);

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
  it("reference odds without a stake do not generate fictional ROI",()=>{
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
    expect(k.map(x=>[x.kind,x.stats.resolved])).toEqual([["consensus",0],["consensus_elite",0],["recorded_model",1],["ml",0],["ensemble",0],["moderate",0],["lean",0],["exploratory_form",1],["preliminary",1]]);
    expect(k[2]!.stats.winrate).toBe(0);
  });
});

describe("winrate series",()=>{
  it("is cumulative in settlement order and includes only resolved picks",()=>{
    expect(winrateSeries(rows).map(p=>[p.won,p.lost,p.winrate])).toEqual([[1,0,1],[2,0,1],[2,1,0.667]]);
    expect(winrateSeries([r("p")])).toEqual([]);
  });
});

const original={kind:"recorded_model",basis:"moderate",team1_id:"a",team2_id:"b",picked_team_id:"b",
  recorded_at:"2026-11-03T10:00:00Z",scheduled_at:"2026-11-03T12:00:00Z",inputs:{probability1:.35}};
describe("recorded opinion probability",()=>{
  it("rejects invalid observation times",()=>{
    for(const value of [NaN,Infinity,-Infinity])expect(readOpinionProbability(original,value)).toBeNull();
  });
  it("uses the original picked ID and p1, for both recorded model bases",()=>{
    expect(recordedOpinionProbability(original)).toBe(.65);
    expect(recordedOpinionProbability({...original,basis:"model"})).toBe(.65);
    expect(recordedOpinionProbability({...original,picked_team_id:"a"})).toBe(.35);
    expect(recordedOpinionProbability({...original,inputs:{probability1:"0.3"}})).toBe(.7);
    const changedContext={...original,outcome:"void",reference_odds:100,
      winner_team_id:"a",currentMatch:{team1_id:"b",team2_id:"a",team1_score:2,team2_score:0}};
    expect(recordedOpinionProbability(changedContext)).toBe(.65);
  });
  it("rejects invalid provenance without inventing a selection or borrowing odds",()=>{
    for(const changes of [
      {kind:"exploratory_form"},{basis:"form"},{picked_team_id:null},{picked_team_id:"other"},
      {team1_id:"b"},{team1_id:null},{inputs:null},{inputs:[]},{inputs:{}},
      {inputs:{probability1:NaN}},{inputs:{probability1:""}},{inputs:{probability1:1}},
      {inputs:{probability1:0}},{recorded_at:original.scheduled_at},
      {recorded_at:"2026-11-04T00:00:00Z"},{recorded_at:"bad date"},
      {recorded_at:"2026-11-06T10:00:00Z",scheduled_at:"2026-11-06T12:00:00Z"},
    ])expect(recordedOpinionProbability({...original,...changes})).toBeNull();
  });
});

describe("WinRate by recorded probability band",()=>{
  const bandRows=[
    r("mod-win",{kind:"moderate",outcome:"won",recordedProbability:.6496}),
    r("mod-loss",{kind:"moderate",outcome:"lost",recordedProbability:.60}),
    r("strong-win",{kind:"moderate",outcome:"won",recordedProbability:recordedOpinionProbability(original)}),
    r("strong-pending",{kind:"moderate",outcome:"pending",recordedProbability:.6996}),
    r("very-void",{kind:"moderate",outcome:"void",recordedProbability:.70}),
    r("very-loss",{kind:"recorded_model",outcome:"lost",recordedProbability:.90}),
    r("below",{kind:"recorded_model",outcome:"won",recordedProbability:.58}),
    r("unknown",{outcome:"lost"}),r("abstained",{kind:"neutral",outcome:"abstained"}),
  ];
  it("keeps raw boundaries, separate denominators and an unclassified group",()=>{
    const groups=statsByProbabilityBand(bandRows);
    expect(groups.map(g=>[g.label,g.stats.won,g.stats.lost,g.stats.pending,g.stats.voids,g.stats.winrate]))
      .toEqual([["Moderado",1,1,0,0,.5],["Forte",1,0,1,0,1],["Muito forte",0,1,0,1,0],["Sem faixa",1,1,0,0,.5]]);
    const total=opinionStats(bandRows);
    for(const key of ["total","picks","won","lost","pending","voids","abstained","resolved"] as const)
      expect(groups.reduce((sum,g)=>sum+g.stats[key],0)).toBe(total[key]);
    expect(groups.every(g=>g.stats.units===null&&g.stats.roi===null)).toBe(true);
  });
  it("honours existing scope filters and keeps empty bands unavailable",()=>{
    const selected=filterOpinions(bandRows,{...NO_FILTERS,kind:"recorded_model"});
    const groups=statsByProbabilityBand(selected);
    expect(groups.map(g=>g.stats.resolved)).toEqual([0,0,1,1]);
    expect(groups[0]!.stats.winrate).toBeNull();
    expect(statsByProbabilityBand([]).every(g=>g.stats.winrate===null)).toBe(true);
  });
});
