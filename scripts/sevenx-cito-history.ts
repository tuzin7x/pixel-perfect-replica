// Histórico 100% Cito: matches/past (últimos dias) -> public.matches + mapas. Substitui a PandaScore.
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const dir=process.env.CREDENTIALS_DIRECTORY;
if(!dir) throw new Error("Credenciais do histórico indisponíveis");
const [key,citoKey]=await Promise.all(["jwt","cito-key"].map(name=>readFile(join(dir,name),"utf8").then(t=>t.trim())));
const parts=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+900}];
const coded=parts.map(p=>Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
const jwt=`${coded}.${createHmac("sha256",key!).update(coded).digest("base64url")}`;
const days=Math.min(Math.max(Number(process.env.CITO_HISTORY_DAYS??"3"),1),400);
const insertAfter="2026-11-27T00:00:00Z"; // antes disso o histórico já vem da PandaScore antiga: só vincula.

async function cito(path:string){
  const res=await fetch(`https://api.citoapi.com/api/v1/cs2/${path}`,{headers:{"x-api-key":citoKey!},signal:AbortSignal.timeout(15000)});
  if(!res.ok) throw new Error(`CitoAPI HTTP ${res.status}`);
  const body=await res.json();
  if(body?.success!==true) throw new Error("Resposta Cito incompleta");
  return body;
}
const rows:any[]=[];
for(let page=1;page<=40;page++){
  const body=await cito(`matches/past?days=${days}&page=${page}&limit=200`);
  const data=Array.isArray(body.data)?body.data:[];
  rows.push(...data);
  if(data.length===0||body.pagination?.hasMore===false||(body.pagination?.totalPages&&page>=body.pagination.totalPages)) break;
}
const total:Record<string,number>={};
for(let i=0;i<rows.length;i+=150){
  const res=await fetch("http://127.0.0.1:17300/rpc/sevenx_import_cito_history",{method:"POST",
    headers:{Authorization:`Bearer ${jwt}`,"Content-Type":"application/json"},
    body:JSON.stringify({p_rows:rows.slice(i,i+150),p_insert_after:insertAfter}),signal:AbortSignal.timeout(60000)});
  if(!res.ok) throw new Error(`Banco HTTP ${res.status}`);
  for(const [k,v] of Object.entries(await res.json() as Record<string,number>)) total[k]=(total[k]??0)+v;
}
console.log(JSON.stringify({days,fetched:rows.length,...total}));
