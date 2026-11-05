import {normalizeFirecrawlResults,type FirecrawlResult} from "./providers/firecrawl";

/**
 * Source discovery for the detailed match dossier only.
 * Search snippets are NOT verified facts or training features.
 * Prevent free user traffic from silently exhausting Firecrawl credits.
 */
const cache=new Map<string,{at:number;rows:FirecrawlResult[]}>();
const TTL=60*60_000;
const daily={day:"",used:0};
const MAX_SEARCHES_PER_DAY=24;
export type ExternalContext={
  sources:FirecrawlResult[];checkedAt:string;
  status:"found"|"unavailable"|"budget"|"empty";
  note:string;
};
const cleanName=(s:string)=>s.replace(/[^\p{L}\p{N} .-]/gu,"").trim().slice(0,45);
export async function findFreshCS2Context(team1:string,team2:string):Promise<ExternalContext>{
  const at=new Date().toISOString();
  const names=[cleanName(team1),cleanName(team2)];
  if(names.some(x=>x.length<2))return {sources:[],checkedAt:at,status:"empty",
    note:"Equipes não identificadas para pesquisa externa."};
  const key=names.join(" vs ").toLowerCase();
  const hit=cache.get(key);
  if(hit&&Date.now()-hit.at<TTL)return {sources:hit.rows,checkedAt:at,
    status:hit.rows.length?"found":"empty",note:"Pesquisa em cache, links para conferência manual."};
  const day=at.slice(0,10);
  if(daily.day!==day){daily.day=day;daily.used=0;}
  if(daily.used>=MAX_SEARCHES_PER_DAY)return {sources:[],checkedAt:at,
    status:"budget",note:"Cota diária de notícias atingida; sem dados externos presumidos."};
  const keyEnv=process.env.FIRECRAWL_API_KEY;
  if(!keyEnv)return {sources:[],checkedAt:at,status:"unavailable",
    note:"Pesquisa de notícias não configurada no servidor."};
  daily.used++;
  try{
    const response=await fetch("https://api.firecrawl.dev/v2/search",{
      method:"POST",headers:{Authorization:"Bearer "+keyEnv,"Content-Type":"application/json"},
      body:JSON.stringify({
        query:'"'+names[0]+'" "'+names[1]+'" Counter Strike 2 CS2 roster stand-in substitute benched lineup ESIC latest news',
        sources:[{type:"web"}],limit:5,tbs:"qdr:m",
        excludeDomains:["hltv.org"],highlights:false,
      }),signal:AbortSignal.timeout(12000),
    });
    if(!response.ok)throw new Error("search unavailable");
    const payload:unknown=await response.json();
    let rows=normalizeFirecrawlResults(payload,at)
      .filter(x=>/\b(cs2|counter.strike|roster|player|lineup|major|esport|coach)\b/i
        .test(x.title+" "+x.description))
      .slice(0,4);
    // If the combined fixture query has no coverage, inspect indexed team
    // communications. Do not claim the account is official without verification.
    if(!rows.length&&daily.used<MAX_SEARCHES_PER_DAY){
      daily.used++;
      try{
        const social=await fetch("https://api.firecrawl.dev/v2/search",{
          method:"POST",
          headers:{Authorization:"Bearer "+keyEnv,"Content-Type":"application/json"},
          body:JSON.stringify({
            query:'"'+names[0]+'" Counter Strike 2 roster lineup site:x.com',
            sources:[{type:"web"}],limit:3,tbs:"qdr:m",highlights:false,
          }),signal:AbortSignal.timeout(9000),
        });
        if(social.ok){
          const body:unknown=await social.json();
          rows=normalizeFirecrawlResults(body,at)
            .filter(x=>/\b(cs2|counter.strike|roster|lineup|player|esport)\b/i
              .test(x.title+" "+x.description)).slice(0,3);
        }
      }catch{/* No social-source claim without a verified response. */}
    }
    cache.set(key,{at:Date.now(),rows});
    if(cache.size>160)cache.delete(cache.keys().next().value!);
    return {sources:rows,checkedAt:at,status:rows.length?"found":"empty",
      note:"Links de notícias recentes: manchetes não são fatos validados nem influenciam o percentual."};
  }catch{return {sources:[],checkedAt:at,status:"unavailable",
    note:"Busca externa indisponível. Não inferimos mudanças de elenco nem condição dos jogadores."};}
}
