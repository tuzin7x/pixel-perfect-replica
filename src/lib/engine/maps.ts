import { projectSeries, type SeriesFormat, type SeriesProjection, maxMaps } from "./series";

/**
 * Exploratory pre-game BO score distribution from source-confirmed ordered maps
 * and historical wins/losses. Not the series Elo model and never a substitute
 * for a vetted map-specific predictive model.
 *
 * This deliberately returns null if maps, veto order or sufficient
 * map-specific history are absent. No guessed veto and no 50% placeholders.
 */
export interface MapHistory {
  teamId: string;
  mapId: string | null;
  mapsPlayed: number | null;
  wins: number | null;
}
export interface ConfirmedMap {
  mapId: string | null;
  order: number;
  confirmed: boolean;
}
export interface MapForecast {
  mapId: string;
  order: number;
  probabilityTeam1: number;
  team1Samples: number;
  team2Samples: number;
}
export interface VetoProjection {
  format: SeriesFormat;
  source: "confirmed_order_and_historical_map_results";
  maps: MapForecast[];
  series: SeriesProjection;
}

const MIN_MAP_SAMPLE = 8;
const PRIOR_WEIGHT = 6;

export function projectSeriesFromConfirmedMaps(args:{
  format: string|null;
  team1Id: string|null;
  team2Id: string|null;
  confirmedMaps: ConfirmedMap[];
  history: MapHistory[];
}):VetoProjection|null {
  const {format,team1Id,team2Id,confirmedMaps,history}=args;
  if(format!=="BO1"&&format!=="BO3"&&format!=="BO5")return null;
  if(!team1Id||!team2Id||team1Id===team2Id)return null;
  const needed=maxMaps(format);
  const maps=[...confirmedMaps].sort((a,b)=>a.order-b.order);
  if(maps.length<needed)return null;
  const chosen=maps.slice(0,needed);
  if(chosen.some((m,i)=>!m.confirmed||!m.mapId||m.order!==i+1))return null;
  if(new Set(chosen.map(m=>m.mapId)).size!==needed)return null;

  const outputs:MapForecast[]=[];
  for(const map of chosen) {
    const mapId=map.mapId!;
    const a=history.find(x=>x.teamId===team1Id&&x.mapId===mapId);
    const b=history.find(x=>x.teamId===team2Id&&x.mapId===mapId);
    if(!a||!b || a.mapsPlayed===null||b.mapsPlayed===null
      ||a.wins===null||b.wins===null
      ||!Number.isInteger(a.mapsPlayed)||!Number.isInteger(b.mapsPlayed)
      ||a.mapsPlayed<MIN_MAP_SAMPLE||b.mapsPlayed<MIN_MAP_SAMPLE
      ||!Number.isInteger(a.wins)||!Number.isInteger(b.wins)
      ||a.wins<0||b.wins<0||a.wins>a.mapsPlayed||b.wins>b.mapsPlayed)return null;
    // Symmetric prior of three wins / three losses for both teams.
    const rateA=(a.wins+PRIOR_WEIGHT/2)/(a.mapsPlayed+PRIOR_WEIGHT);
    const rateB=(b.wins+PRIOR_WEIGHT/2)/(b.mapsPlayed+PRIOR_WEIGHT);
    const oddsA=rateA/(1-rateA);
    const oddsB=rateB/(1-rateB);
    const probabilityTeam1=oddsA/(oddsA+oddsB);
    outputs.push({
      mapId,order:map.order,probabilityTeam1,
      team1Samples:a.mapsPlayed,team2Samples:b.mapsPlayed,
    });
  }
  return {
    format,source:"confirmed_order_and_historical_map_results",
    maps:outputs,series:projectSeries(format,outputs.map(m=>m.probabilityTeam1)),
  };
}
