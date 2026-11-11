import {faceitUniqueTeam,normalizeFaceitResearch,
  type FaceitResearch,type FaceitResearchKind} from "./faceit";

const API="https://open.faceit.com/data/v4";
const TTL=90_000;
const cache=new Map<string,{at:number;value:FaceitResearch|null}>();
async function request(path:string,key:string):Promise<unknown>{
  // Fixed paths only. No user-controlled hosts and no freeform URL path input.
  let response:Response;
  try{
    response=await fetch(API+path,{headers:{
      Authorization:"Bearer "+key,Accept:"application/json",
    },cache:"no-store",signal:AbortSignal.timeout(11_000)});
  }catch{throw new Error("FACEIT indisponível ou demorou a responder.");}
  if(response.status===404)return null;
  if(response.status===401||response.status===403)
    throw new Error("A FACEIT recusou a chave ou o acesso solicitado.");
  if(response.status===429)
    throw new Error("Limite de chamadas FACEIT atingido; tente novamente depois.");
  if(!response.ok)throw new Error("Falha na consulta FACEIT (HTTP "+response.status+").");
  return response.json();
}

/** On-demand, read-only research. No unverified cross-provider team merge. */
export async function researchFaceit(kind:FaceitResearchKind,
  query:string):Promise<FaceitResearch|null>{
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("Configure FACEIT_API_KEY no ambiente do servidor.");
  const q=query.trim();
  if(q.length<2||q.length>60||!/^[-\p{L}\p{N}_. ]+$/u.test(q))
    throw new Error("Nome FACEIT inválido para pesquisa.");
  const cachedKey=kind+":"+q.toLowerCase();
  const cached=cache.get(cachedKey);
  if(cached&&Date.now()-cached.at<TTL)return cached.value;
  // Only an exact nickname lookup may identify a FACEIT team.
  const identity=kind==="player"?
    await request("/players?nickname="+encodeURIComponent(q)+"&game=cs2",key):
    await request("/search/teams?nickname="+encodeURIComponent(q)+"&game=cs2&limit=25",key);
  const raw=kind==="team"&&identity&&typeof identity==="object"?
    faceitUniqueTeam((identity as {items?:unknown}).items,q):identity;
  if(!raw||typeof raw!=="object")return null;
  const id=kind==="player"?(raw as {player_id?:unknown}).player_id:
    (raw as {team_id?:unknown}).team_id;
  if(typeof id!=="string"||!/^[a-zA-Z0-9-]{8,100}$/.test(id))return null;
  const stats=await request((kind==="player"?"/players/":"/teams/")+
    encodeURIComponent(id)+"/stats/cs2",key);
  const result=normalizeFaceitResearch(kind,raw,stats,new Date().toISOString());
  if(cache.size>=64)cache.clear();
  cache.set(cachedKey,{at:Date.now(),value:result});
  return result;
}

/** IDs come from an explicit reviewed cross-provider mapping. Never resolve
 * them from approximate names in an unattended job. */
export async function researchFaceitById(kind:FaceitResearchKind,id:string):
  Promise<FaceitResearch|null>{
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("Configure FACEIT_API_KEY no backend.");
  if(!/^[a-zA-Z0-9-]{8,100}$/.test(id))
    throw new Error("Identidade FACEIT externa inválida.");
  const root=(kind==="team"?"/teams/":"/players/")+encodeURIComponent(id);
  const identity=await request(root,key);
  if(!identity)return null;
  const stats=await request(root+"/stats/cs2",key);
  const normalized=normalizeFaceitResearch(kind,identity,stats,new Date().toISOString());
  return normalized?.id===id?normalized:null;
}

/** Key-only connectivity probe. The official CS2 game endpoint is stable and
 * does not require any player/team identity. Exposes no credential or raw data.
 * Important: a configured key is not proof of authentication until this
 * request succeeds against FACEIT.
 */
export async function probeFaceitConnection():Promise<{
  authenticated:boolean;game:"cs2";checkedAt:string;
}>{
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente do servidor.");
  const game=await request("/games/cs2",key);
  if(!game||typeof game!=="object"||Array.isArray(game))
    throw new Error("FACEIT retornou resposta de jogo inválida.");
  return {authenticated:true,game:"cs2",checkedAt:new Date().toISOString()};
}

/** Minimal, quota-conscious FACEIT player lookup for background discovery.
 * Reads identity metadata ONLY. It does not imply the same PandaScore player.
 */
export async function lookupFaceitPlayerCandidate(nickname:string):
  Promise<import("@/lib/engine/faceit-identity").FaceitCandidateIdentity|null>{
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente.");
  const q=nickname.trim();
  if(q.length<2||q.length>60||!/^[-\p{L}\p{N}_. ]+$/u.test(q))
    return null;
  const raw=await request("/players?nickname="+encodeURIComponent(q)+
    "&game=cs2",key);
  return parseFaceitPlayerIdentity(raw);
}

/** FACEIT's official player lookup by CS2 SteamID64 works even when the
 * FACEIT nickname differs from the professional competition nickname.
 * Only accept a result whose returned CS2 game_player_id matches EXACTLY.
 */
export async function lookupFaceitPlayerBySteam(steamId:string):
  Promise<import("@/lib/engine/faceit-identity").FaceitCandidateIdentity|null>{
  if(!/^7656119[0-9]{10}$/.test(steamId))return null;
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente.");
  const result=await request("/players?game=cs2&game_player_id="+
    encodeURIComponent(steamId),key);
  const faceit=parseFaceitPlayerIdentity(result);
  return faceit?.hasCs2&&faceit.gamePlayerId===steamId?faceit:null;
}

function parseFaceitPlayerIdentity(raw:unknown):
  import("@/lib/engine/faceit-identity").FaceitCandidateIdentity|null{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const player=raw as Record<string,unknown>;
  const id=typeof player.player_id==="string"?player.player_id:"";
  const faceitName=typeof player.nickname==="string"?player.nickname:"";
  if(!/^[A-Za-z0-9-]{8,100}$/.test(id)||!faceitName)return null;
  const games=player.games&&typeof player.games==="object"?
    player.games as Record<string,unknown>:{};
  const cs2=games.cs2&&typeof games.cs2==="object"?
    games.cs2 as Record<string,unknown>:null;
  const steam=cs2&&typeof cs2.game_player_id==="string"?
    cs2.game_player_id:null;
  const country=typeof player.country==="string"&&
    /^[A-Za-z]{2}$/.test(player.country)?player.country.toUpperCase():null;
  const level=cs2&&typeof cs2.skill_level==="number"?cs2.skill_level:null;
  const elo=cs2&&typeof cs2.faceit_elo==="number"?cs2.faceit_elo:null;
  return {
    verified:player.verified===true,skillLevel:level,elo,
    id,nickname:faceitName,country,hasCs2:Boolean(cs2),
    gamePlayerId:steam&&/^7656119[0-9]{10}$/.test(steam)?steam:null,
    sourceUrl:"https://www.faceit.com/en/players/"+
      encodeURIComponent(faceitName),
  };
}

/** Official per-player recent CS2 match stats (last 20 FACEIT matches). */
export async function fetchFaceitRecentForm(playerId:string){
  if(!/^[A-Za-z0-9-]{8,100}$/.test(playerId))return null;
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente.");
  const raw=await request("/players/"+encodeURIComponent(playerId)+"/games/cs2/stats?limit=20",key);
  const {summarizeFaceitRecent}=await import("@/lib/engine/faceit-form");
  return summarizeFaceitRecent(raw);
}

/** FACEIT player identity by FACEIT id (profile incl. verified/level/Elo). */
export async function lookupFaceitPlayerById(id:string){
  if(!/^[A-Za-z0-9-]{8,100}$/.test(id))return null;
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente.");
  return parseFaceitPlayerIdentity(await request("/players/"+encodeURIComponent(id),key));
}

/** Co-players of a FACEIT player in recent CS2 matches: id -> {nickname, count, skillLevel}. */
export async function faceitCoPlayers(playerId:string,limit=30){
  if(!/^[A-Za-z0-9-]{8,100}$/.test(playerId))return new Map();
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("FACEIT_API_KEY ausente.");
  const raw:any=await request("/players/"+encodeURIComponent(playerId)+"/history?game=cs2&limit="+Math.min(100,limit),key);
  const out=new Map<string,{nickname:string;count:number;skillLevel:number|null}>();
  for(const it of Array.isArray(raw?.items)?raw.items:[]){
    for(const side of Object.values(it?.teams??{}) as any[]){
      const ps=Array.isArray(side?.players)?side.players:[];
      if(!ps.some((p:any)=>p?.player_id===playerId))continue; // only the player's own side
      for(const p of ps){
        if(!p?.player_id||p.player_id===playerId||!/^[A-Za-z0-9-]{8,100}$/.test(p.player_id))continue;
        const prev=out.get(p.player_id);
        out.set(p.player_id,{nickname:String(p.nickname??""),count:(prev?.count??0)+1,
          skillLevel:typeof p.skill_level==="number"?p.skill_level:prev?.skillLevel??null});
      }
    }
  }
  return out;
}

/** Read-only research probe (2026-11-10): which official FACEIT Data API paths an admin may
 * read through `/api/admin/faceit-probe`, to check with real answers whether professional
 * matches played on FACEIT (ESEA, ESL Challenger League) expose lineups and picked maps
 * before kickoff. Fixed host, GET only, fixed path shapes; nothing is stored. */
const PROBE_PATHS:readonly RegExp[]=[
  /^\/organizers\?name=[A-Za-z0-9 %._-]{2,40}$/,
  /^\/organizers\/[A-Za-z0-9-]{8,60}\/championships\?offset=\d{1,4}&limit=\d{1,3}$/,
  /^\/championships\?game=cs2&type=(ongoing|upcoming|past|all)&offset=\d{1,4}&limit=\d{1,3}$/,
  /^\/championships\/[A-Za-z0-9-]{8,60}$/,
  /^\/championships\/[A-Za-z0-9-]{8,60}\/matches\?type=(ongoing|upcoming|past|all)&offset=\d{1,4}&limit=\d{1,3}$/,
  /^\/search\/championships\?name=[A-Za-z0-9 %._-]{2,40}&game=cs2&offset=\d{1,4}&limit=\d{1,3}$/,
  /^\/search\/teams\?nickname=[A-Za-z0-9 %._-]{2,40}&game=cs2&offset=\d{1,4}&limit=\d{1,3}$/,
  /^\/matches\/[A-Za-z0-9-]{6,80}$/,
  /^\/players\/[A-Za-z0-9-]{8,60}\/history\?game=cs2&offset=\d{1,3}&limit=\d{1,2}$/,
  /^\/teams\/[A-Za-z0-9-]{8,60}$/,
  /^\/leagues\/[A-Za-z0-9-]{8,60}$/,
  /^\/leagues\/[A-Za-z0-9-]{8,60}\/seasons\/\d{1,3}$/,
];
export const faceitProbePathAllowed=(path:string):boolean=>
  typeof path==="string"&&path.length<=200&&PROBE_PATHS.some(r=>r.test(path));
export async function faceitProbe(path:string):Promise<unknown>{
  if(!faceitProbePathAllowed(path))throw new Error("Caminho FACEIT não permitido na sonda.");
  const key=process.env.FACEIT_API_KEY;
  if(!key)throw new Error("Configure FACEIT_API_KEY no backend.");
  return request(path,key);
}


/** Research read for the owner's self-hosted ML runner (2026-11-11, player statistics of ESEA /
 * ESL Challenger League matches): the FACEIT key stays on the server and the runner asks through
 * `/api/cron/ml` (OIDC of this repository's workflow only). Fixed host, GET only, four fixed
 * path shapes (ESEA organizer, a championship, a match, a player's history); nothing is stored here and nothing reaches a pick. */
export const FACEIT_ESEA_ORGANIZER="08b06cfc-74d0-454b-9a51-feda4b6b18da";
const RESEARCH_PATHS:readonly RegExp[]=[
  new RegExp("^/organizers/"+FACEIT_ESEA_ORGANIZER+"/championships\\?offset=\\d{1,5}&limit=100$"),
  /^\/championships\/[A-Za-z0-9-]{8,60}\/matches\?type=past&offset=\d{1,5}&limit=100$/,
  /^\/matches\/[A-Za-z0-9-]{6,80}\/stats$/,
  // League competitions are not in the organizer's list: they are found in players' match history.
  /^\/players\/[A-Za-z0-9-]{8,60}\/history\?game=cs2&offset=\d{1,4}&limit=100$/,
];
export const faceitResearchPathAllowed=(path:unknown):path is string=>
  typeof path==="string"&&path.length<=200&&RESEARCH_PATHS.some(r=>r.test(path));
/** `status` is FACEIT's HTTP status (0 = no answer); `data` only for 200. The runner backs off on 429. */
export async function faceitResearchGet(path:unknown):Promise<{status:number;data:unknown}>{
  if(!faceitResearchPathAllowed(path))return {status:400,data:null};
  const key=process.env.FACEIT_API_KEY;
  if(!key)return {status:401,data:null};
  try{
    const r=await fetch(API+path,{headers:{Authorization:"Bearer "+key,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15_000)});
    if(!r.ok){await r.body?.cancel();return {status:r.status,data:null};}
    return {status:200,data:await r.json()};
  }catch{return {status:0,data:null};}
}
