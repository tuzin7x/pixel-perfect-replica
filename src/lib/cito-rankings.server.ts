import {citoQuota,hasCitoKey} from "@/lib/cito.server";
import {parseCitoRanking,type CitoRanking,type CitoRankingKind} from "@/lib/cito-rankings";

const CACHE_MS=12*60*60_000;
const cache=new Map<CitoRankingKind,{at:number;ranking:CitoRanking}>();
const running=new Map<CitoRankingKind,Promise<{ranking:CitoRanking|null;error:string|null}>>();
const allowed=["world","vrs"] as const;

async function readOne(kind:CitoRankingKind):Promise<{ranking:CitoRanking|null;error:string|null}> {
  const stored=cache.get(kind);
  if(stored && Date.now()-stored.at<CACHE_MS) return {ranking:stored.ranking,error:null};
  try{
    const quota=await citoQuota();
    if(!quota.automaticAllowed){
      return {ranking:stored?.ranking??null,error:
        "Consulta pausada para preservar a cota CitoAPI. Restantes: "+
        (quota.remaining??"não informado")+"."};
    }
    const url="https://api.citoapi.com/api/v1/cs2/rankings/"+kind+"?limit=100&page=1";
    const response=await fetch(url,{
      headers:{"x-api-key":process.env["CITO_API_KEY"]!.trim(),Accept:"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(17000),
    });
    if(response.status===429)return {ranking:stored?.ranking??null,
      error:"Limite de requisições da CitoAPI atingido."};
    if(response.status===401||response.status===403)return {ranking:stored?.ranking??null,
      error:"A CitoAPI não autorizou a chave ou o plano."};
    if(!response.ok)return {ranking:stored?.ranking??null,
      error:"Falha temporária CitoAPI (HTTP "+response.status+")."};
    const body:unknown=await response.json();
    const parsed=parseCitoRanking(body,kind,new Date().toISOString());
    if(!parsed)return {ranking:stored?.ranking??null,error:
      "A resposta da CitoAPI não contém uma classificação completa e validada."};
    cache.set(kind,{at:Date.now(),ranking:parsed});
    return {ranking:parsed,error:null};
  }catch{
    return {ranking:stored?.ranking??null,
      error:"Não foi possível confirmar os rankings na CitoAPI nesta consulta."};
  }
}
async function cachedRead(kind:CitoRankingKind){
  const old=running.get(kind);
  if(old)return old;
  const task=readOne(kind).finally(()=>running.delete(kind));
  running.set(kind,task);
  return task;
}
/**
 * Accessed by authenticated users only, not public APIs. At most two provider
 * requests per 12h per warm server instance. Quota guard fails closed.
 * Do not persist or expose raw provider responses.
 */
export async function readCitoRankings(){
  if(!hasCitoKey())return {
    configured:false,
    world:null as CitoRanking|null,vrs:null as CitoRanking|null,
    worldError:"Configure CITO_API_KEY nos Secrets do servidor.",
    vrsError:"Configure CITO_API_KEY nos Secrets do servidor.",
  };
  const [world,vrs]=await Promise.all([cachedRead("world"),cachedRead("vrs")]);
  return {
    configured:true,world:world.ranking,vrs:vrs.ranking,
    worldError:world.error,vrsError:vrs.error,
  };
}
