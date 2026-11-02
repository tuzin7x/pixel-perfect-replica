import {normalizedTeam} from "./market-data";

export type CatalogTeamRow={id:string;name:string};
const aliasVariants:Record<string,string[]>={
  natusvincere:["Natus Vincere","NAVI","NaVi"],
  falcons:["Team Falcons","Falcons"],
  liquid:["Liquid","Team Liquid"],
  mouz:["MOUZ","Mousesports"],
  aurora:["Aurora Gaming","Aurora"],
  mongolz:["TheMongolz","The MongolZ","Mongolz"],
  g2:["G2","G2 Esports"],
  faze:["FaZe","FaZe Clan"],
  nip:["Ninjas in Pyjamas","NIP"],
  betboom:["BetBoom Team","BetBoom"],
  sinners:["Saint Sinners","Sinners"],
};
export function catalogTeamCandidates(names:string[]):string[]{
  const all=new Set<string>();
  for(const original of names){
    if(typeof original!=="string"||original.length>140)continue;
    all.add(original);
    const canonical=normalizedTeam(original);
    for(const variant of aliasVariants[canonical]??[])all.add(variant);
  }
  return [...all].slice(0,300);
}
/** Never assign an ambiguous normalized name to a random team ID. */
export function resolveCatalogTeams(names:string[],rows:CatalogTeamRow[]):
  Record<string,CatalogTeamRow|null>{
  const byKey=new Map<string,CatalogTeamRow[]>();
  for(const row of rows){
    const key=normalizedTeam(row.name);
    if(!key)continue;
    byKey.set(key,[...(byKey.get(key)??[]),row]);
  }
  const found:Record<string,CatalogTeamRow|null>={};
  for(const name of names){
    const matches=byKey.get(normalizedTeam(name))??[];
    const unique=new Map(matches.map(row=>[row.id,row]));
    found[name]=unique.size===1?[...unique.values()][0]!:null;
  }
  return found;
}
