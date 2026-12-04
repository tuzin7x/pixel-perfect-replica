import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const dir=process.env.CREDENTIALS_DIRECTORY;
if(!dir) throw new Error("Credenciais da memória indisponíveis");
const [key,cito]=await Promise.all(["jwt","cito-key"].map(name=>readFile(join(dir,name),"utf8").then(t=>t.trim())));
const parts=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+600}];
const coded=parts.map(p=>Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
const jwt=`${coded}.${createHmac("sha256",key!).update(coded).digest("base64url")}`;
const matchId=/^cs2-match-[0-9]+$/;
const teamId=/^cs2-team-[0-9]+$/;
const trim=(s:unknown,n=150)=>typeof s==="string"?s.slice(0,n):null;
const int=(n:unknown)=>Number.isInteger(n)&&Number(n)>=0?Number(n):null;
const lookup=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?v:null;
let quotaRemaining:number|null=null;

async function citoData(path:string) {
  const res=await fetch(`https://api.citoapi.com/api/v1/cs2/${path}`,{
    headers:{"x-api-key":cito!},signal:AbortSignal.timeout(9000),
  });
  const remaining=res.headers.get("X-Cito-Credits-Remaining");
  if(remaining!==null&&Number.isFinite(Number(remaining))) quotaRemaining=Number(remaining);
  if(!res.ok) throw new Error(`CitoAPI HTTP ${res.status}`);
  const body=await res.json();
  if(body?.success!==true) throw new Error("Resposta Cito incompleta");
  return body.data;
}

async function db(path:string,body?:unknown) {
  const res=await fetch(`http://127.0.0.1:17300/${path}`,{
    method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${jwt}`,"Content-Type":"application/json"},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000),
  });
  if(!res.ok) throw new Error(`Banco da memória HTTP ${res.status}`);
  return await res.json();
}

function scorecard(row:any) {
  const cito_id=row.id,team_a=row.team1Id,team_b=row.team2Id,winner=row.winnerTeamId;
  const starts_at=lookup(row.startsAt),ends_at=lookup(row.endsAt);
  if(!matchId.test(cito_id??"")||!teamId.test(team_a??"")||!teamId.test(team_b??"")||
    team_a===team_b||!([team_a,team_b].includes(winner))||!starts_at||!ends_at||Date.parse(ends_at)<Date.parse(starts_at)) return null;
  return {cito_id,team_a,team_b,winner,starts_at,ends_at,fact:{
    team1Name:trim(row.team1Name),team2Name:trim(row.team2Name),score1:int(row.team1Score),score2:int(row.team2Score),
    format:int(row.bestOf),eventId:trim(row.eventId),eventName:trim(row.eventName),stageName:trim(row.stageName),
    tier:trim(row.event?.tier,20),prestige:int(row.event?.prestigeScore),
    resultType:trim(row.resultType,24),isForfeit:row.isForfeit===true,
  },maps:null};
}

function mapFacts(rows:any[]) {
  return rows.filter(m=>m?.status==="completed"&&typeof m.mapName==="string"&&int(m.team1Score)!==null&&int(m.team2Score)!==null)
    .map(m=>({map:trim(m.mapName,35),slot:int(m.mapNumber),score1:int(m.team1Score),score2:int(m.team2Score),
      winner:trim(m.winnerTeamId),forfeit:m.isForfeit===true,
      lineup:(Array.isArray(m.playerStats)?m.playerStats:[]).filter((p:any)=>teamId.test(p.teamId??"")&&/^cs2-player-[0-9]+$/.test(p.playerId??""))
        .slice(0,20).map((p:any)=>({team:p.teamId,id:p.playerId,name:trim(p.playerName,55),kills:int(p.kills),deaths:int(p.deaths)}))}));
}

const observed=new Set<string>();
let newFacts=0, details=0;
for (let page=1;page<=5;page++) {
  if(quotaRemaining!==null&&quotaRemaining<100) break;
  const batch=await citoData(`matches/past?days=2&limit=200&page=${page}`);
  if(!Array.isArray(batch)) throw new Error("CitoAPI não devolveu lista de partidas");
  const rows=[];
  for(const match of batch) {
    const record=scorecard(match);
    if(!record||observed.has(record.cito_id))continue;
    observed.add(record.cito_id);rows.push(record);
  }
  if(rows.length) newFacts+=Number(await db("rpc/sevenx_save_cito_memory",{p_rows:rows}));
  if(batch.length<200||!rows.length)break;
}
const pending=await db("sevenx_cito_match_memory?select=cito_id,team_a,team_b,winner,starts_at,ends_at,fact&maps=is.null&order=ends_at.desc&limit=6");
for(const row of pending) {
  if(quotaRemaining!==null&&quotaRemaining<100)break;
  if(!matchId.test(row.cito_id))continue;
  try {
    const maps=await citoData(`matches/${row.cito_id}/maps`);
    if(!Array.isArray(maps))continue;
    const parsed=mapFacts(maps);
    if(parsed.length) details+=Number(await db("rpc/sevenx_save_cito_memory",{p_rows:[{...row,maps:parsed}]}));
  } catch(error) {
    console.warn(error instanceof Error?error.message:"Enriquecimento Cito indisponível");
    if(String(error).includes("429"))break;
  }
}
let scheduled=0;
if(quotaRemaining===null||quotaRemaining>=100) {
  for(let page=1;page<=3;page++) {
    const upcoming=await citoData(`matches/upcoming?limit=200&page=${page}`);
    if(!Array.isArray(upcoming))break;
    const rows=Array.from(new Map(upcoming.filter(r=>matchId.test(r?.id??"")&&teamId.test(r?.team1Id??"")&&
      teamId.test(r?.team2Id??"")&&lookup(r?.startsAt)).map(r=>[r.id,{cito_id:r.id,team_a:r.team1Id,team_b:r.team2Id,
        scheduled_at:r.startsAt,fact:{team1Name:trim(r.team1Name),team2Name:trim(r.team2Name),format:int(r.bestOf),
          eventName:trim(r.eventName),stageName:trim(r.stageName),tier:trim(r.event?.tier,20)}}])).values());
    if(rows.length) scheduled+=Number(await db("rpc/sevenx_record_cito_future",{p_rows:rows}));
    if(upcoming.length<200||quotaRemaining!==null&&quotaRemaining<100)break;
  }
}
console.log(JSON.stringify({observed:observed.size,archived:newFacts,details,scheduled,quotaRemaining}));
