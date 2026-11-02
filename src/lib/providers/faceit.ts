/** FACEIT public Data API v4 normalization. Never confuse FACEIT teams
 * with PandaScore professional teams without explicit identity evidence. */
export type FaceitResearchKind="player"|"team";
export type FaceitResearch={
  kind:FaceitResearchKind;
  id:string;
  name:string;
  sourceUrl:string;
  game:"cs2";
  country:string|null;
  elo:number|null;
  skillLevel:number|null;
  statistics:Array<{name:string;value:string}>;
  segments:Array<{label:string;stats:Array<{name:string;value:string}>}>;
  fetchedAt:string;
};
const obj=(x:unknown):Record<string,unknown>|null=>
  !!x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const str=(x:unknown,max=120)=>
  typeof x==="string"&&x.trim().length>0&&x.trim().length<=max?x.trim():null;
const number=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:null;
const cleanText=(x:unknown):string|null=>{
  if(typeof x!=="string"&&typeof x!=="number")return null;
  const v=String(x).trim();
  return v.length>0&&v.length<=70&&/^[\p{L}\p{N}\s.,+%:\/()-]+$/u.test(v)?v:null;
};
export function faceitFields(raw:unknown,max=14):Array<{name:string;value:string}>{
  const stats=obj(raw);
  if(!stats)return [];
  return Object.entries(stats).slice(0,80).flatMap(([name,value])=>{
    const label=cleanText(name),v=cleanText(value);
    return label&&v?[{name:label,value:v}]:[];
  }).slice(0,max);
}
export function faceitUniqueTeam(items:unknown,query:string):Record<string,unknown>|null{
  if(!Array.isArray(items))return null;
  const norm=(s:string)=>s.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  const exact=items.map(obj).filter((v):v is Record<string,unknown>=>Boolean(v))
    .filter(v=>norm(str(v.nickname)??"")===norm(query));
  const ids=new Set(exact.map(v=>str(v.team_id)).filter(Boolean));
  return ids.size===1?exact[0]!:null;
}
export function normalizeFaceitResearch(
  kind:FaceitResearchKind,identity:unknown,statistics:unknown,fetchedAt:string,
):FaceitResearch|null{
  const person=obj(identity);
  if(!person)return null;
  const id=str(kind==="player"?person.player_id:person.team_id,100);
  const name=str(person.nickname,100);
  if(!id||!name||!Number.isFinite(Date.parse(fetchedAt)))return null;
  const game=obj(obj(person.games)?.cs2);
  const skill=number(game?.skill_level);
  const elo=number(game?.faceit_elo);
  const sourceUrl=kind==="player"?"https://www.faceit.com/en/players/"+encodeURIComponent(name):
    "https://www.faceit.com/en/teams/"+encodeURIComponent(name);
  const s=obj(statistics);
  const segments=Array.isArray(s?.segments)?s.segments.slice(0,7).flatMap(x=>{
    const row=obj(x);
    const label=str(row?.label,80)??str(row?.mode,80);
    return label?[{label,stats:faceitFields(row?.stats,7)}]:[];
  }):[];
  return {kind,id,name,sourceUrl,game:"cs2",
    country:str(person.country,30),elo:elo!==null&&elo>=0?elo:null,
    skillLevel:skill!==null&&skill>=1&&skill<=10?skill:null,
    statistics:faceitFields(s?.lifetime),segments,fetchedAt};
}
