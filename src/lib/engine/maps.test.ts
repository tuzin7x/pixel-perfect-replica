import { describe, expect, it } from "vitest";
import { projectSeriesFromConfirmedMaps } from "./maps";
const histories=[
{teamId:"A",mapId:"mirage",mapsPlayed:25,wins:18},
{teamId:"B",mapId:"mirage",mapsPlayed:23,wins:9},
{teamId:"A",mapId:"nuke",mapsPlayed:21,wins:8},
{teamId:"B",mapId:"nuke",mapsPlayed:24,wins:14},
{teamId:"A",mapId:"inferno",mapsPlayed:18,wins:12},
{teamId:"B",mapId:"inferno",mapsPlayed:20,wins:10},
];
const maps=[{mapId:"mirage",order:1,confirmed:true},
{mapId:"nuke",order:2,confirmed:true},
{mapId:"inferno",order:3,confirmed:true}];

describe("confirmed map/veto projections",()=>{
  it("projects BO3 exact score distribution from confirmed maps with samples",()=>{
    const p=projectSeriesFromConfirmedMaps({
      format:"BO3",team1Id:"A",team2Id:"B",confirmedMaps:maps,history:histories,
    });
    expect(p?.maps).toHaveLength(3);
    expect(p?.maps[0]?.probabilityTeam1).toBeGreaterThan(0.5);
    expect(p?.maps[1]?.probabilityTeam1).toBeLessThan(0.5);
    expect(p?.series.outcomes.reduce((s,x)=>s+x.probability,0)).toBeCloseTo(1);
  });
  it("never guesses maps, incomplete vetos or unknown teams",()=>{
    expect(projectSeriesFromConfirmedMaps({
      format:"BO3",team1Id:"A",team2Id:"B",confirmedMaps:maps.slice(0,2),history:histories,
    })).toBeNull();
    expect(projectSeriesFromConfirmedMaps({
      format:"BO3",team1Id:"A",team2Id:"B",
      confirmedMaps:maps.map(x=>({...x,confirmed:false})),history:histories,
    })).toBeNull();
    expect(projectSeriesFromConfirmedMaps({
      format:"BO3",team1Id:"A",team2Id:"?",confirmedMaps:maps,history:histories,
    })).toBeNull();
  });
  it("requires at least eight genuine maps per team for all series maps",()=>{
    expect(projectSeriesFromConfirmedMaps({
      format:"BO3",team1Id:"A",team2Id:"B",confirmedMaps:maps,
      history:histories.map(x=>({...x,mapsPlayed:x.teamId==="B"?7:x.mapsPlayed})),
    })).toBeNull();
  });
});
