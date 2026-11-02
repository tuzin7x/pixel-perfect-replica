import {citoQuota,hasCitoKey} from "@/lib/cito.server";
import {parseCitoRanking,adaptOfficialValveRanking,type CitoRanking,type CitoRankingKind} from "@/lib/cito-rankings";

const CACHE_MS=12*60*60_000;
const cache=new Map<CitoRankingKind,{at:number;ranking:CitoRanking}>();
const running=new Map<CitoRankingKind,Promise<{ranking:CitoRanking|null;error:string|null}>>();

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
    const PAGE_SIZE=100;
    const MAX_PAGES=10;
    const all:unknown[]=[];
    let firstMeta:Record<string,unknown>|null=null;
    let completed=false;
    let edition:string|null=null;
    for(let page=1;page<=MAX_PAGES;page++){
      // Respect the provider's monthly allowance before every request.
      // Cito's /health quota response is cached briefly, so leave headroom.
      const pageQuota=await citoQuota();
      if(pageQuota.remaining!==null && pageQuota.remaining<=120){
        return {ranking:stored?.ranking??null,
          error:"Ranking completo não consultado: cota CitoAPI reservada."};
      }
      const url="https://api.citoapi.com/api/v1/cs2/rankings/"+
        kind+"?limit="+PAGE_SIZE+"&page="+page;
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
      if(!body||typeof body!=="object"||Array.isArray(body))
        return {ranking:stored?.ranking??null,error:"Resposta de ranking inválida."};
      const result=body as Record<string,unknown>;
      if(result.success!==true||!Array.isArray(result.data))
        return {ranking:stored?.ranking??null,error:"Resposta de ranking inválida."};
      const meta=result.meta&&typeof result.meta==="object"&&!Array.isArray(result.meta)
        ?result.meta as Record<string,unknown>:null;
      if(!meta||meta.availability&&meta.availability!=="available"||
        meta.ranking&&meta.ranking!==kind)
        return {ranking:stored?.ranking??null,error:"Metadados do ranking inválidos."};
      const date=typeof meta.rankingDate==="string"?meta.rankingDate.slice(0,10):null;
      if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))
        return {ranking:stored?.ranking??null,error:"Edição do ranking não identificada."};
      if(edition&&edition!==date)
        return {ranking:stored?.ranking??null,error:"A edição do ranking mudou durante a paginação. Aguarde a próxima atualização."};
      edition=date;
      if(!firstMeta)firstMeta=meta;
      const rows=result.data as unknown[];
      if(rows.length>PAGE_SIZE)return {ranking:stored?.ranking??null,
        error:"A API retornou uma página maior que o limite solicitado."};
      if(rows.length===0){completed=true;break;}
      all.push(...rows);
      const total=typeof meta.total==="number"&&Number.isInteger(meta.total)&&meta.total>=0
        ?meta.total:null;
      if(total!==null&&all.length>=total){completed=true;break;}
      if(rows.length<PAGE_SIZE){completed=true;break;}
    }
    if(!completed)return {ranking:stored?.ranking??null,
      error:"A API ainda possui mais de "+(MAX_PAGES*PAGE_SIZE)+
        " equipes. O limite de segurança foi atingido; nenhum ranking incompleto foi publicado."};
    const parsed=parseCitoRanking({success:true,meta:firstMeta,data:all},kind,new Date().toISOString());
    if(!parsed)return {ranking:stored?.ranking??null,error:
      "A CitoAPI retornou páginas com posições, pontos ou edições inconsistentes."};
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
 * Valve publishes dated, publicly readable VRS documents. This is a fallback,
 * not the continuously updated aggregator VRS. Always show its publication date.
 */
async function officialVrsFallback(why:string):Promise<{ranking:CitoRanking|null;error:string|null}>{
  try{
    const {latestValveRanking}=await import("@/lib/valve-ranking.server");
    const data=await latestValveRanking();
    const ranking=adaptOfficialValveRanking(data,new Date().toISOString());
    if(ranking)return {ranking,error:why};
  }catch{ /* The dated Valve release may be missing or GitHub may be unavailable. */ }
  return {ranking:null,error:why+" O documento oficial da Valve também está indisponível."};
}

/**
 * Accessed by authenticated users only, not public APIs. At most two provider
 * ranking refreshes per 12h per warm server instance (each may be paginated). Quota guard fails closed.
 * Do not persist or expose raw provider responses.
 */
export async function readCitoRankings(){
  if(!hasCitoKey()){
    const official=await officialVrsFallback("CitoAPI não configurada. Exibindo a última edição publicada pela Valve.");
    return {
      configured:false,world:null as CitoRanking|null,vrs:official.ranking,
      worldError:"Configure CITO_API_KEY nos Secrets do servidor.",
      vrsError:official.error,
    };
  }
  const [world,vrs]=await Promise.all([cachedRead("world"),cachedRead("vrs")]);
  const resolvedVrs=vrs.ranking? vrs:
    await officialVrsFallback((vrs.error??"Ranking VRS CitoAPI indisponível.")+
      " Exibindo a última edição publicada pela Valve.");
  return {
    configured:true,world:world.ranking,vrs:resolvedVrs.ranking,
    worldError:world.error,vrsError:resolvedVrs.error,
  };
}
