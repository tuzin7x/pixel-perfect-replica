import seed from "./updates-seed.json";

export type UpdateCategory="feature"|"fix"|"improvement"|"integration";
export type UpdateItem={
  id:string;
  version:string;
  publishedAt:string;
  kind:UpdateCategory;
  title:string;
  summary:string;
  details:string[];
  featured:boolean;
};
export type UpdatesFeed={
  schemaVersion:1;
  version:string;
  generatedAt:string;
  source:"github-main";
  entries:UpdateItem[];
};

export const UPDATE_TIMEZONE="America/Sao_Paulo";
export const UPDATE_FEED_REFRESH_MS=60_000;
const categoryTypes=new Set(["feature","fix","improvement","integration"]);
const versionPattern=/^v\d+\.\d+\.\d+$/;
const safeText=(v:unknown,max:number)=>
  typeof v==="string"&&v.trim().length>0&&v.length<=max;
const validDate=(v:unknown)=>
  typeof v==="string"&&!Number.isNaN(Date.parse(v))&&
  /^\d{4}-\d{2}-\d{2}T/.test(v);

export function parseUpdatesFeed(raw:unknown):UpdatesFeed {
  if(raw===null||typeof raw!=="object"||Array.isArray(raw))
    throw new Error("Formato das atualizações inválido.");
  const feed=raw as Record<string,unknown>;
  if(feed.schemaVersion!==1||feed.source!=="github-main"||
    !safeText(feed.version,40)||!versionPattern.test(feed.version as string)||
    !validDate(feed.generatedAt)||
    !Array.isArray(feed.entries)||feed.entries.length>350)
      throw new Error("Feed de atualizações inválido.");

  const unique=new Set<string>();
  const entries:UpdateItem[]=[];
  for(const item of feed.entries) {
    if(!item||typeof item!=="object"||Array.isArray(item))
      throw new Error("Nota de versão inválida.");
    const record=item as Record<string,unknown>;
    if(!safeText(record.id,90)||!safeText(record.version,40)||
      !versionPattern.test(record.version as string)||
      !validDate(record.publishedAt)||
      !categoryTypes.has(record.kind as string)||
      !safeText(record.title,140)||!safeText(record.summary,450)||
      !Array.isArray(record.details)||record.details.length>6||
      record.details.some(d=>!safeText(d,400))||
      typeof record.featured!=="boolean"||
      unique.has(record.id as string))throw new Error("Registro de atualização inválido.");
    unique.add(record.id as string);
    entries.push({
      id:record.id as string,version:record.version as string,
      publishedAt:record.publishedAt as string,
      kind:record.kind as UpdateCategory,
      title:record.title as string,summary:record.summary as string,
      details:record.details as string[],featured:record.featured as boolean,
    });
  }
  entries.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
  return {schemaVersion:1,source:"github-main",
    version:feed.version as string,
    generatedAt:feed.generatedAt as string,entries};
}

export const INITIAL_UPDATES_FEED:UpdatesFeed=parseUpdatesFeed(seed);

export const updateCategoryName:Record<UpdateCategory,string>={
  feature:"Novidade",fix:"Correção",improvement:"Melhoria",integration:"Integração",
};
export const updateCategoryPlural:Record<UpdateCategory,string>={
  feature:"Novidades",fix:"Correções",improvement:"Melhorias",integration:"Integrações",
};

export function updateDayKey(utc:string):string {
  const parts=new Intl.DateTimeFormat("en-US",{
    timeZone:UPDATE_TIMEZONE,day:"2-digit",month:"2-digit",year:"numeric",
  }).formatToParts(new Date(utc));
  const part=(type:string)=>parts.find(p=>p.type===type)?.value??"";
  return part("year")+"-"+part("month")+"-"+part("day");
}
export function updateDayHeading(utc:string):string {
  return new Intl.DateTimeFormat("pt-BR",{
    timeZone:UPDATE_TIMEZONE,weekday:"long",
    day:"2-digit",month:"long",year:"numeric",
  }).format(new Date(utc));
}
export function updateDateAndTime(utc:string):string {
  return new Intl.DateTimeFormat("pt-BR",{
    timeZone:UPDATE_TIMEZONE,
    day:"2-digit",month:"long",year:"numeric",
    hour:"2-digit",minute:"2-digit",hour12:false,
  }).format(new Date(utc));
}
export function updateClock(utc:string):string {
  return new Intl.DateTimeFormat("pt-BR",{
    timeZone:UPDATE_TIMEZONE,hour:"2-digit",minute:"2-digit",hour12:false,
  }).format(new Date(utc));
}
export function filterUpdates(feed:UpdatesFeed,category:"all"|UpdateCategory,term:string):UpdateItem[]{
  const q=term.trim().toLocaleLowerCase("pt-BR").normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"");
  return feed.entries.filter(item=>{
    if(category!=="all"&&item.kind!==category)return false;
    if(!q)return true;
    const haystack=[item.title,item.summary,item.version,...item.details]
      .join(" ").toLocaleLowerCase("pt-BR").normalize("NFD")
      .replace(/[\u0300-\u036f]/g,"");
    return haystack.includes(q);
  });
}
export function groupUpdateDays(items:UpdateItem[]):Array<{day:string;label:string;items:UpdateItem[]}>{
  const groups=new Map<string,{day:string;label:string;items:UpdateItem[]}>();
  for(const item of items){
    const day=updateDayKey(item.publishedAt);
    let group=groups.get(day);
    if(!group){
      group={day,label:updateDayHeading(item.publishedAt),items:[]};
      groups.set(day,group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}
