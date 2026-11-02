/**
 * CitoAPI's two separate CS2 ranking endpoints.
 * This is an independent aggregator, not HLTV or ValveSoftware themselves.
 * Every value comes from the provider's response; never infer missing scores.
 */
export type CitoRankingKind="world"|"vrs";
export type CitoRankedTeam={
  name:string;position:number;points:number;change:number|null;
  region:string|null;teamId:string|null;
  alsoRankedAt:number|null;
};
export type CitoRanking={
  kind:CitoRankingKind;
  rankingDate:string;
  source:"CitoAPI"|"ValveSoftware";
  sourceUrl:string;
  teams:CitoRankedTeam[];
  checkedAt:string;
  complete:boolean;
};

const obj=(v:unknown):Record<string,unknown>|null=>
  v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const isoDay=(value:unknown):string|null=>
  typeof value==="string" && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) &&
  Number.isFinite(Date.parse(value))?value.slice(0,10):null;

export function parseCitoRanking(value:unknown,kind:CitoRankingKind,checkedAt:string):CitoRanking|null {
  const body=obj(value);
  if(!body || body.success!==true || !Array.isArray(body.data)) return null;
  const meta=obj(body.meta);
  if(meta?.availability && meta.availability!=="available") return null;
  if(meta?.ranking && meta.ranking!==kind) return null;
  const date=isoDay(meta?.rankingDate)??isoDay(obj(body.data[0])?.rankingDate);
  if(!date || date>"2100-01-01") return null;
  const sourceUrl="https://api.citoapi.com/api/v1/cs2/rankings/"+kind;
  const raw=body.data;
  if(raw.length<10 || raw.length>2000) return null;
  const teams:CitoRankedTeam[]=[];
  const ranks=new Set<number>();
  const names=new Set<string>();
  for(const item of raw) {
    const row=obj(item);
    if(!row) return null;
    const name=typeof row.teamName==="string"?row.teamName.trim():"";
    const position=row.rank;
    const points=row.points;
    if(!name || name.length>110 || typeof position!=="number" ||
      !Number.isInteger(position) || position<1 || position>1500 ||
      typeof points!=="number" || !Number.isInteger(points) ||
      points<0 || points>1000000) return null;
    const key=name.toLocaleLowerCase();
    // Valve VRS ranks five-player rosters, so one organisation can legitimately
    // occupy more than one position after a lineup change. World ranking does not.
    if(ranks.has(position)||(kind==="world"&&names.has(key)))return null;
    ranks.add(position);names.add(key);
    const changed=row.change;
    const change=typeof changed==="number"&&Number.isInteger(changed)&&
      Math.abs(changed)<=1500?changed:null;
    const region=typeof row.region==="string"&&row.region.length<=70?row.region:null;
    const teamId=typeof row.teamId==="string"&&/^cs2-team-\d{1,16}$/.test(row.teamId)?
      row.teamId:null;
    const rankedAt=row.alsoRankedAt;
    const alsoRankedAt=kind==="vrs"&&typeof rankedAt==="number"&&
      Number.isInteger(rankedAt)&&rankedAt>=1&&rankedAt<position?rankedAt:null;
    const rowDate=isoDay(row.rankingDate);
    if(rowDate && rowDate!==date)return null;
    teams.push({name,position,points,change,region,teamId,alsoRankedAt});
  }
  // Prevent silently using a partial/unsorted page as a live world ranking.
  if(teams.some((t,i)=>i>0 && t.position<=teams[i-1]!.position))return null;
  if(teams[0]!.position!==1)return null;
  return {kind,rankingDate:date,source:"CitoAPI",sourceUrl,teams,checkedAt,complete:true};
}


/** Explicitly marked fallback to the dated standings published by Valve. */
export function adaptOfficialValveRanking(input:unknown,checkedAt:string):CitoRanking|null {
  const doc=obj(input);
  if(!doc||doc.source!=="ValveSoftware"||doc.ranking!=="VRS Global"||
    typeof doc.publishedOn!=="string"||!isoDay(doc.publishedOn)||
    typeof doc.sourceUrl!=="string"||
    !/^https:\/\/raw\.githubusercontent\.com\/ValveSoftware\/counter-strike_regional_standings\/main\/invitation\/\d{4}\/standings_global_\d{4}_\d{2}_\d{2}\.md$/.test(doc.sourceUrl)||
    !Array.isArray(doc.teams)||doc.teams.length<20||doc.teams.length>1200) return null;
  const teams:CitoRankedTeam[]=[];
  const ranks=new Set<number>();
  for(const item of doc.teams){
    const row=obj(item);
    if(!row)return null;
    const position=row.position;
    const points=row.points;
    const name=typeof row.name==="string"?row.name.trim():"";
    if(typeof position!=="number"||!Number.isInteger(position)||
      position<1||position>2000||ranks.has(position)||
      typeof points!=="number"||!Number.isFinite(points)||points<0||
      points>1000000||name.length<1||name.length>110) return null;
    if(teams.length && position<=teams[teams.length-1]!.position)return null;
    ranks.add(position);
    teams.push({name,position,points,change:null,region:null,teamId:null,alsoRankedAt:null});
  }
  if(teams[0]?.position!==1)return null;
  return {
    kind:"vrs",rankingDate:doc.publishedOn.slice(0,10),
    source:"ValveSoftware",sourceUrl:doc.sourceUrl,teams,checkedAt,complete:true,
  };
}
