import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Row = Record<string, unknown>;
type Task = { kind: string; subject: string };
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const pick = (value: unknown, fields: string) => Object.fromEntries(fields.split(" ")
  .filter(field => row(value)[field] != null).map(field => [field,row(value)[field]]));
const list = (value: unknown, fields: string, cap: number) => Array.isArray(value)
  ? value.slice(0,cap).map(item=>pick(item,fields)).filter(item=>Object.keys(item).length) : [];
const stats = "playerId playerName teamId mapId kills deaths assists adr kast rating firstKills firstDeaths headshots";
const maps = "mapName mapNameCanonical played wins losses latestPlayedAt ctRounds ctWins tRounds tWins pistolRounds pistolWins ecoRounds ecoWins forceRounds forceWins fullBuyRounds fullBuyWins";
const econ = "ctRounds ctWins tRounds tWins pistolRounds pistolWins ecoRounds ecoWins forceRounds forceWins fullBuyRounds fullBuyWins";
const books = "playerId playerName teamId teamName maps openingKills openingDeaths openingDuelAttempts openingDuelSuccessRate clutchAttempts clutchesWon clutchWinPercent wins1v1 wins1v2 wins1v3Plus utilityEvents flashes smokes fireGrenades heGrenades utilityPerMap pistolRoundsPlayed pistolRoundsWon pistolWinPercent";

function endpoint(kind:string,id:string): string | undefined {
  const routes:Record<string,string>={
    match:`matches/${id}`,"match-players":`matches/${id}/player-stats`,
    "team-maps":`teams/${id}/map-stats?days=90`,roster:`teams/${id}/roster-history?limit=15&changesLimit=20`,
    trends:`teams/${id}/trends?limit=12`,"roster-changes":`roster-changes/recent?teamId=${id}&limit=18`,
    transfers:`transfers?team_id=${id}&limit=25`,"transfers-global":"transfers/recent?limit=120",
    "player-career":`players/${id}/career`,
    participants:`events/${id}/participants?limit=100`,schedule:`events/${id}/matches?limit=100`,
    standings:`events/${id}/standings`,bracket:`events/${id}/bracket`,
    "game-stats":`games/${id}/stats`,rounds:`games/${id}/rounds`,
    events:`games/${id}/events?limit=100`,economy:`maps/${id}/economy`,
    "map-pool":"map-pool",pistols:"stats/pistol-rounds?limit=200",
    opening:"stats/opening-duels?limit=200",clutches:"stats/clutches?limit=200",utility:"stats/utility?limit=200",
  };
  return routes[kind];
}

function compact(kind:string,data:unknown):Row|null {
  const x=row(data);
  if(x.dataAvailable===false||x.data_available===false)return null;
  switch(kind){
    case "match": return pick(x,"id eventId startsAt stageName team1Id team2Id");
    case "team-maps": return {maps:list(x.maps,maps,20),economy:pick(x.sideEconomy,econ)};
    case "roster": {
      const fields="playerId playerName playerNickname role fromAt toAt isActive tenureKnown mapsPlayed";
      return {players:list(x.activePlayers,fields,8),historical:list(x.rosterHistory??x.formerPlayers??x.currentRoster,fields,30),
        known:x.rosterTenureKnown,partial:x.partialRoster};
    }
    case "trends": return {trends:list(x.trends,"periodStart periodEnd matches matchWins maps mapWins winRate mapWinPercent opponentDifficulty",12)};
    case "roster-changes": return {changes:list(x.changes,"changeId playerId playerName changeType teamId fromTeamId toTeamId effectiveAt detectedAt confidence",18)};
    case "transfers": case "transfers-global":
      return {transfers:list(x.transfers,"transferKey playerId playerName fromTeamId fromTeamName toTeamId toTeamName status transferDate detectedAt",120)};
    case "player-career": return {...pick(x,"playerId playerNickname"),
      totals:pick(x.totals,"matches maps kills deaths adr kast rating openingKills openingDeaths openingDuelCoverage"),
      byTeam:list(x.byTeam,"teamId teamName firstMapAt lastMapAt maps rating consistencyScore volatilityScore",12)};
    case "participants": return {teams:list(x.teams,"teamId teamName seed status worldRankAtEvent vrsRankAtEvent",100)};
    case "schedule": return {matches:list(data,"id team1Id team2Id startsAt endsAt stageName status bestOf",100)};
    case "standings":return {teams:list(x.standings,"teamId teamName seed seedStage placement rank worldRankAtEvent vrsRankAtEvent",120)};
    case "bracket": {
      const array=(value:unknown)=>Array.isArray(value)?value:[];
      const match=(m:Row)=>({...pick(m,"id matchId winnerType loserType"),
        teams:list(m.teams,"id placeholder",2)});
      const swiss=row(x.swiss),groups=[...array(x.bracket),...array(x.groupStage),...array(x.playIn),...array(x.otherBrackets)];
      const matches=groups.flatMap(g=>array(row(g).rounds).flatMap(r=>array(row(r).matches).map(m=>match(row(m)))));
      const buckets=array(swiss.buckets).map(b=>({record:row(b).record,matches:array(row(b).matches).map(m=>match(row(m)))}));
      return {matches,swiss:{format:swiss.format,buckets}};
    }
    case "match-players":
    case "game-stats": return {players:list(data,stats,75)};
    case "rounds": return {rounds:list(x.rounds,"round winnerSide winnerTeamId winReason firstKillTeamId firstKillPlayerId killCount",60)};
    case "events": return {events:list(data,"round type seconds weapon headshot tradeKill damage actor target assister",100)};
    case "economy": return {players:Array.isArray(x.players)?x.players.slice(0,12).map(value=>{
      const p=row(value);
      return {...pick(p,"playerId playerName teamId"),rounds:list(p.byRound,
        "round roundNumber startMoney moneySpent equipmentValue roundStartEquipmentValue buyType",60)};
    }):[]};
    case "map-pool": return {pool:list(x.inPool,"slug name mapNameCanonical inPoolSince",12)};
    case "pistols": case "opening": case "clutches": case "utility": return {leaders:list(data,books,200)};
    default:return null;
  }
}

const dir=process.env.CREDENTIALS_DIRECTORY;
if(!dir)throw new Error("Credenciais da coleta Cito indisponíveis");
const [jwtKey,citoKey]=await Promise.all(["jwt","cito-key"].map(name=>readFile(join(dir,name),"utf8").then(x=>x.trim())));
const header=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+180}]
  .map(x=>Buffer.from(JSON.stringify(x)).toString("base64url")).join(".");
const jwt=header+"."+createHmac("sha256",jwtKey).update(header).digest("base64url");

async function rpc(name:string,body:unknown) {
  const res=await fetch("http://127.0.0.1:17300/rpc/"+name,{method:"POST",headers:{
    Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10_000)});
  if(!res.ok)throw new Error(name+" HTTP "+res.status);
  const content=await res.text();
  return content?JSON.parse(content):null;
}

let paused=false,quota:number|null=null;
async function collect(task:Task){
  if(!/^(global|cs2-(team|event|player|match)-[0-9]+(-map-[1-5])?)$/.test(task.subject))return null;
  const path=endpoint(task.kind,task.subject);
  if(!path)return null;
  try {
    const res=await fetch("https://api.citoapi.com/api/v1/cs2/"+path,{
      headers:{"x-api-key":citoKey},signal:AbortSignal.timeout(8_000)});
    const remaining=res.headers.get("X-Cito-Credits-Remaining");
    if(remaining!==null&&Number.isFinite(Number(remaining)))quota=Math.min(quota??Infinity,Number(remaining));
    if(res.status===429||quota!==null&&quota<1000)paused=true;
    if(!res.ok)return {...task,payload:null,status:res.status===404||res.status===403?"unavailable":"retry",retry_hours:2};
    const body=await res.json();
    const payload=body?.success===true?compact(task.kind,body.data):null;
    const populated=payload&&Object.values(payload).some(value=>Array.isArray(value)?value.length>0:value!==null&&value!==undefined);
    const history=["rounds","events","economy","game-stats","match-players"].includes(task.kind);
    const rosterUpdate=["match","schedule","roster-changes","transfers","transfers-global","bracket","standings"].includes(task.kind);
    return {...task,payload:populated?payload:null,status:populated?"available":"unavailable",
      retry_hours:populated?(history?720:rosterUpdate?6:24):6};
  }catch{
    return {...task,payload:null,status:"retry",retry_hours:2};
  }
}

const jobs=await rpc("sevenx_cito_scout_queue",{p_limit:16}) as Task[];
const summary:Record<string,string>={};
for(let i=0;i<jobs.length&&!paused;i+=3){
  const results=(await Promise.all(jobs.slice(i,i+3).map(collect))).filter(item=>item!==null);
  if(results.length)await rpc("sevenx_save_cito_scout",{p_rows:results});
  for(const result of results)summary[result.kind]=result.status;
}
console.log(JSON.stringify({jobs:jobs.length,quota,paused,summary}));
