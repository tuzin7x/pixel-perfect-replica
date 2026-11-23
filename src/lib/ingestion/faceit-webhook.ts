/**
 * Pure FACEIT webhook rules (no I/O). FACEIT does not sign deliveries; the
 * only authentication is the custom header value configured in App Studio.
 */
export const FACEIT_WEBHOOK_HEADER="x-cs2-faceit-webhook-token";
export const FACEIT_WEBHOOK_MAX_BYTES=256_000;
export const FACEIT_WEBHOOK_EVENTS=[
  "match_object_created","match_status_ready","match_status_finished",
  "match_status_cancelled","match_status_aborted","match_demo_ready",
  "tournament_object_updated",
] as const;
export type FaceitWebhookEventName=typeof FACEIT_WEBHOOK_EVENTS[number];

const ID=/^[a-zA-Z0-9-]{4,100}$/;
const PAST_WINDOW_MS=7*24*3600_000;
const FUTURE_SKEW_MS=10*60_000;

/** Constant-time comparison of two UTF-8 strings via byte XOR. */
export function tokenMatches(received:string|null,expected:string|undefined):boolean{
  if(!expected||expected.length<32||!received)return false;
  const enc=new TextEncoder();
  const a=enc.encode(received),b=enc.encode(expected);
  let diff=a.length^b.length;
  for(let i=0;i<b.length;i++)diff|=(a[i]??0)^b[i]!;
  return diff===0;
}

export interface ParsedFaceitEvent{
  event:FaceitWebhookEventName;
  entityId:string;
  eventId:string|null;
  transactionId:string|null;
  organizerId:string|null;
  timestamp:string|null;
  updatedAt:string|null;
  demoUrls:string[];
  dedupeKey:string;
}
export type ParseResult=
  |{ok:true;value:ParsedFaceitEvent}
  |{ok:false;reason:"invalid_shape"|"unsupported_event"|"invalid_entity"|"stale"|"future"};

const str=(v:unknown,max=120)=>typeof v==="string"&&v.length>0&&v.length<=max?v:null;
const obj=(v:unknown)=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const iso=(v:unknown)=>{
  const s=str(v,40);if(!s)return null;
  const t=Date.parse(s);return Number.isFinite(t)?new Date(t).toISOString():null;
};

/** Allowlisted demo hosts only; links are recorded, never downloaded here. */
export function safeDemoUrls(v:unknown):string[]{
  if(!Array.isArray(v))return [];
  return v.slice(0,10).filter((u):u is string=>{
    if(typeof u!=="string"||u.length>500)return false;
    try{const p=new URL(u);return p.protocol==="https:"&&/(^|\.)faceit(-cdn)?\.(com|net)$/.test(p.hostname);}
    catch{return false;}
  });
}

export function parseFaceitEvent(body:unknown,now=Date.now()):ParseResult{
  const root=obj(body);const payload=obj(root?.payload);
  if(!root||!payload)return {ok:false,reason:"invalid_shape"};
  const event=str(root.event,60);
  if(!event||!(FACEIT_WEBHOOK_EVENTS as readonly string[]).includes(event))
    return {ok:false,reason:"unsupported_event"};
  const entityId=str(payload.id,100);
  if(!entityId||!ID.test(entityId))return {ok:false,reason:"invalid_entity"};
  const timestamp=iso(root.timestamp);
  if(timestamp){
    const t=Date.parse(timestamp);
    if(now-t>PAST_WINDOW_MS)return {ok:false,reason:"stale"};
    if(t-now>FUTURE_SKEW_MS)return {ok:false,reason:"future"};
  }
  const updatedAt=iso(payload.updated_at);
  const e=event as FaceitWebhookEventName;
  // Status transitions happen once per entity; retries/replays collapse.
  // Tournament updates are versioned by their own updated_at (or event id).
  const version=e==="tournament_object_updated"
    ?(updatedAt??str(root.event_id,100)??str(root.transaction_id,100)??"na"):"once";
  return {ok:true,value:{
    event:e,entityId,
    eventId:str(root.event_id,100),transactionId:str(root.transaction_id,100),
    organizerId:str(payload.organizer_id,100),timestamp,updatedAt,
    demoUrls:e==="match_demo_ready"?safeDemoUrls(payload.demo_url):[],
    dedupeKey:`${e}:${entityId}:${version}`,
  }};
}

export interface VerifiedFaceitResult{
  status:"FINISHED";winner:"faction1"|"faction2"|null;
  score:{faction1:number;faction2:number}|null;
  faction1:{id:string|null;name:string|null};faction2:{id:string|null;name:string|null};
  finishedAt:string|null;
}
/** Accept a result only when FACEIT's API itself reports a coherent FINISHED match. */
export function verifiedFinishedResult(match:unknown,expectedId:string):VerifiedFaceitResult|null{
  const m=obj(match);
  if(!m||m.match_id!==expectedId||m.status!=="FINISHED")return null;
  const results=obj(m.results);const score=obj(results?.score);
  const winner=results?.winner==="faction1"||results?.winner==="faction2"?results.winner:null;
  const s1=score?.faction1,s2=score?.faction2;
  const sc=typeof s1==="number"&&typeof s2==="number"&&s1>=0&&s2>=0?{faction1:s1,faction2:s2}:null;
  if(winner&&sc&&(winner==="faction1")!==(sc.faction1>sc.faction2))return null;
  const teams=obj(m.teams);
  const f=(k:string)=>{const t=obj(teams?.[k]);return {id:str(t?.faction_id,100),name:str(t?.name,100)};};
  const fin=typeof m.finished_at==="number"?new Date(m.finished_at*1000).toISOString():null;
  return {status:"FINISHED",winner,score:sc,faction1:f("faction1"),faction2:f("faction2"),finishedAt:fin};
}

/** Best-effort per-isolate limiter; DB dedupe is the real guarantee. */
export function createRateLimiter(limit:number,windowMs:number){
  let start=0,count=0;
  return (now=Date.now())=>{
    if(now-start>windowMs){start=now;count=0;}
    count++;return count<=limit;
  };
}
