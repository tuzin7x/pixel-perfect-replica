import { createHash, createHmac } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CITO_MATCH_ID, parseCitoVeto, vetoAcceptance, vetoCanonical } from "../src/lib/engine/cito-pro.ts";

type Task = { cito_id:string };
const phases: Record<string,string> = {
  upcoming:"upcoming",scheduled:"upcoming",pending:"upcoming",live:"live",in_progress:"live",
  running:"live",completed:"finished",finished:"finished",ended:"finished",cancelled:"cancelled",canceled:"cancelled",
  postponed:"cancelled",
};
const mapStatus: Record<string,string> = {
  upcoming:"upcoming",scheduled:"upcoming",live:"live",in_progress:"live",completed:"finished",finished:"finished",
  map_not_played:"not_played",not_played:"not_played",
};
const text=(v:unknown)=>typeof v==="string"?v.trim().slice(0,110):null;
const score=(v:unknown)=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<=100?Number(v):null;

function mapRows(payload:any,id:string){
  if(!Array.isArray(payload?.maps))return [];
  const rows=new Map<number,object>();
  for(const item of payload.maps.slice(0,10)){
    const slot=item?.mapNumber,name=text(item?.mapName),status=mapStatus[item?.status];
    if(item?.matchId!==id||!Number.isInteger(slot)||slot<1||slot>5||!name||!status)continue;
    if(rows.has(slot))continue;
    rows.set(slot,{slot,map:name.replace(/^de_/i,""),status,score1:score(item.team1Score),score2:score(item.team2Score),
      forfeit:item.isForfeit===true});
  }
  return [...rows].sort((a,b)=>a[0]-b[0]).map(([,entry])=>entry);
}

const credentials=process.env.CREDENTIALS_DIRECTORY;
if(!credentials)throw new Error("Credenciais Cito indisponíveis");
const state=process.env.STATE_DIRECTORY;
const backoff=state?join(state,"backoff-until"):null;
if(backoff&&Number(await readFile(backoff,"utf8").catch(()=>"0"))>Date.now())process.exit(0);
const [jwtKey,citoKey]=await Promise.all(["jwt","cito-key"].map(file=>
  readFile(join(credentials,file),"utf8").then(v=>v.trim())));
const parts=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+180}];
const encoded=parts.map(value=>Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
const jwt=encoded+"."+createHmac("sha256",jwtKey!).update(encoded).digest("base64url");

async function rpc(name:string,data:object={}){
  const response=await fetch("http://127.0.0.1:17300/rpc/"+name,{
    method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},
    body:JSON.stringify(data),signal:AbortSignal.timeout(8000),
  });
  if(!response.ok)throw new Error(name+" HTTP "+response.status);
  return await response.json();
}

const tasks=await rpc("sevenx_cito_lab_maps_queue") as Task[];
let stored=0, complete=0, failed=0;
for(const task of tasks){
  const id=task.cito_id;
  if(!CITO_MATCH_ID.test(id))continue;
  try{
    const response=await fetch("https://api.citoapi.com/api/v1/cs2/matches/"+id,{
      headers:{"x-api-key":citoKey!},signal:AbortSignal.timeout(7500),
    });
    const quota=response.headers.get("X-Cito-Credits-Remaining");
    const reserve=quota!==null&&Number(quota)<100;
    if(response.status===429||reserve){
      const retry=Number(response.headers.get("Retry-After"));
      const pause=reserve?6*3600_000:Number.isFinite(retry)?Math.max(300_000,retry*1000):300_000;
      if(backoff)await writeFile(backoff,String(Date.now()+pause),"utf8");
      break;
    }
    if(!response.ok){failed++;continue;}
    const payload=await response.json();
    const item=payload?.data;
    const phase=phases[item?.status];
    if(payload?.success!==true||item?.id!==id||!phase){failed++;continue;}
    const veto=parseCitoVeto(item);
    const teamsKnown=veto?.team1Id&&veto.team2Id&&veto.team1Id!==veto.team2Id;
    const confirmed=teamsKnown&&vetoAcceptance(veto!).ok;
    const reported=veto?.vetoStatus;
    const status=confirmed?"complete":reported==="pending"||reported==="unavailable"||reported==="forfeit_no_veto"
      ?reported:"unconfirmed";
    const ballot=confirmed?{
      bestOf:veto!.bestOf,team1:veto!.team1Id,team2:veto!.team2Id,announcedAt:veto!.announcedAt,
      hash:createHash("sha256").update(vetoCanonical(veto!)).digest("hex"),
      steps:veto!.steps.map(step=>({...step,teamName:step.teamId===veto!.team1Id?text(item.team1Name):
        step.teamId===veto!.team2Id?text(item.team2Name):null})),
    }:null;
    if(await rpc("sevenx_save_cito_lab_maps",{p_match:id,p_phase:phase,p_status:status,p_maps:mapRows(item,id),p_veto:ballot})){
      stored++;if(confirmed)complete++;
    }else failed++;
  }catch(error){
    failed++;
    console.warn(error instanceof Error?error.message:"Consulta Cito indisponível");
  }
}
console.log(JSON.stringify({checked:tasks.length,stored,complete,failed}));
