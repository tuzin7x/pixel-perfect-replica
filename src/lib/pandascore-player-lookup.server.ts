/** Admin-only server-side PandaScore CS player lookup.
 * The returned records are CANDIDATES, not cross-provider identity proof.
 * No provider token is ever returned to the browser.
 */
export type PandaPlayerResult = {
  externalId: string;
  nickname: string;
  realName: string | null;
  country: string | null;
  teamName: string | null;
  sourceUrl: string;
};

const rawObject = (x:unknown):Record<string,unknown>|null =>
  x!==null && typeof x==="object" && !Array.isArray(x)
    ? x as Record<string,unknown>:null;
const word=(x:unknown):string|null=>typeof x==="string"&&x.trim()?x.trim():null;

export function parseOfficialPandaPlayer(input:unknown):PandaPlayerResult|null {
  const row=rawObject(input);
  if(!row)return null;
  const externalId=String(row.id??"");
  const nickname=word(row.name);
  if(!/^\d{1,18}$/.test(externalId)||!nickname||nickname.length>65)return null;
  const first=word(row.first_name),last=word(row.last_name);
  const team=rawObject(row.current_team);
  const nationality=word(row.nationality);
  return {
    externalId,nickname,
    realName:first&&last ? first+" "+last : null,
    country:nationality&&/^[a-z]{2,3}$/i.test(nationality)
      ?nationality.toUpperCase():null,
    teamName:word(team?.name),
    sourceUrl:"https://api.pandascore.co/players/"+externalId,
  };
}

function pandaToken():string {
  if(!process.env.PANDASCORE_API_KEY||
      process.env.PANDASCORE_BETTING_LICENSE_APPROVED!=="true")
    throw new Error("Consulta PandaScore indisponível: chave ou autorização pendente.");
  return process.env.PANDASCORE_API_KEY;
}

async function getPanda(url:URL):Promise<unknown>{
  const response=await fetch(url,{
    headers:{Authorization:"Bearer "+pandaToken(),Accept:"application/json"},
    cache:"no-store",signal:AbortSignal.timeout(10_000),
  });
  if(response.status===401||response.status===403)
    throw new Error("PandaScore recusou o acesso a jogadores.");
  if(response.status===429)
    throw new Error("Limite PandaScore atingido; tente novamente mais tarde.");
  if(!response.ok)
    throw new Error("PandaScore retornou HTTP "+response.status+".");
  return response.json();
}

/** Official CS2-only player search. No nickname alias is assumed. */
export async function searchOfficialPandaPlayers(query:string):Promise<PandaPlayerResult[]>{
  const url=new URL("https://api.pandascore.co/csgo/players");
  url.searchParams.set("search[name]",query);
  url.searchParams.set("per_page","15");
  const data=await getPanda(url);
  if(!Array.isArray(data))throw new Error("Resposta inválida da busca PandaScore.");
  return data.map(parseOfficialPandaPlayer).filter((p):p is PandaPlayerResult=>p!==null);
}

/** Re-fetch the exact selected official record before importing to the DB. */
export async function getOfficialPandaPlayer(externalId:string):Promise<PandaPlayerResult>{
  if(!/^\d{1,18}$/.test(externalId))throw new Error("ID PandaScore inválido.");
  const url=new URL("https://api.pandascore.co/players/"+externalId);
  const player=parseOfficialPandaPlayer(await getPanda(url));
  if(!player||player.externalId!==externalId)
    throw new Error("PandaScore não confirmou essa identidade.");
  return player;
}
