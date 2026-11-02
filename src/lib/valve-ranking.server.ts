/** Authoritative Valve Regional Standings (VRS), not our own Elo model.
 * Reads the latest dated global ranking file published by ValveSoftware.
 * Metadata and scores must come exclusively from the official repository.
 */
export type ValveRankedTeam = {
  position: number;
  points: number;
  name: string;
  roster: string[];
};
export type ValveRanking = {
  source: "ValveSoftware";
  ranking: "VRS Global";
  publishedOn: string;
  sourceUrl: string;
  teams: ValveRankedTeam[];
};

const ROOT = "https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/";
const DIR = "https://api.github.com/repos/ValveSoftware/counter-strike_regional_standings/contents/invitation";
let memo: {value:ValveRanking;at:number}|null=null;
const CACHE_MS=6*60*60_000;

export function parseValveRankingDocument(markdown:string):ValveRankedTeam[] {
  const result: ValveRankedTeam[]=[];
  for(const line of markdown.split(/\r?\n/)) {
    if(!line.startsWith("|"))continue;
    const cells=line.split("|").slice(1,-1).map(x=>x.trim().replaceAll(/<[^>]*>/g,""));
    const position=Number(cells[0]),points=Number((cells[1]??"").replaceAll(",",""));
    const name=cells[2];
    if(!Number.isInteger(position)||position<1||position>1000||
      !Number.isFinite(points)||!name||name.length>100)continue;
    result.push({
      position,points,name,
      roster:(cells[3]??"").split(",").map(x=>x.trim()).filter(Boolean).slice(0,7),
    });
  }
  return result.sort((a,b)=>a.position-b.position);
}

async function jsonFetch(url:string):Promise<unknown> {
  const r=await fetch(url,{
    headers:{"Accept":"application/vnd.github+json","User-Agent":"CS2-Intelligence"},
    signal:AbortSignal.timeout(12000),
  });
  if(!r.ok)throw new Error("GitHub não disponibilizou os rankings da Valve (HTTP "+r.status+").");
  return r.json();
}
type GitFile = {name?:string;type?:string};
const year=String(new Date().getUTCFullYear());
const isYear=(x:GitFile)=>x.type==="dir"&&/^\d{4}$/.test(x.name??"");
async function newestFile():Promise<{filename:string;year:string}> {
  const list=await jsonFetch(DIR) as GitFile[];
  if(!Array.isArray(list))throw new Error("Diretório oficial de rankings indisponível.");
  const years=list.filter(isYear).map(x=>x.name!).sort((a,b)=>b.localeCompare(a));
  // Usually the current year, but allow the last published prior-year snapshot.
  for(const y of years.slice(0,3)) {
    if(Number(y)>Number(year))continue;
    const contents=await jsonFetch(DIR+"/"+y) as GitFile[];
    if(!Array.isArray(contents))continue;
    const files=contents.map(x=>x.name??"")
      .filter(n=>new RegExp("^standings_global_"+y+"_\\d{2}_\\d{2}\\.md$").test(n))
      .sort((a,b)=>b.localeCompare(a));
    if(files.length)return {filename:files[0]!,year:y};
  }
  throw new Error("Nenhum ranking global oficial da Valve foi encontrado.");
}

export async function latestValveRanking():Promise<ValveRanking> {
  if(memo&&Date.now()-memo.at<CACHE_MS)return memo.value;
  try {
    const latest=await newestFile();
    const url=ROOT+"invitation/"+latest.year+"/"+latest.filename;
    const response=await fetch(url,{
      headers:{"Accept":"text/plain","User-Agent":"CS2-Intelligence"},
      signal:AbortSignal.timeout(20000),
    });
    if(!response.ok)throw new Error("Falha ao baixar o ranking oficial da Valve.");
    const markdown=await response.text();
    if(markdown.length>300000)throw new Error("Ranking oficial excedeu o tamanho esperado.");
    const teams=parseValveRankingDocument(markdown);
    if(teams.length<20)throw new Error("Ranking oficial tem dados incompletos.");
    const parts=/standings_global_(\d{4})_(\d{2})_(\d{2})\.md$/.exec(latest.filename)!;
    const publishedOn=parts[1]+"-"+parts[2]+"-"+parts[3];
    const value:ValveRanking={
      source:"ValveSoftware",ranking:"VRS Global",publishedOn,sourceUrl:url,teams,
    };
    memo={value,at:Date.now()};
    return value;
  } catch(error) {
    // Retain already verified official data on transient GitHub outages.
    if(memo)return memo.value;
    throw error;
  }
}
