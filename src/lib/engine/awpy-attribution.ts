import type {AwpyPlayer} from "../awpy-report";

/** Admin must explicitly review which Steam IDs played for each official team.
 * Never infer organization from CT/T side or a player's display name.
 */
export function validateAwpySides(raw:unknown,team1:string[],team2:string[]){
  if(!Array.isArray(raw)||raw.length<10||raw.length>30||
    team1.length<5||team2.length<5||team1.length>12||team2.length>12)
    throw new Error("É necessário identificar no mínimo cinco Steam IDs distintos de cada equipe.");
  const all=[...team1,...team2];
  if(all.some(id=>typeof id!=="string"||!/^\d{16,18}$/.test(id))||
    new Set(all).size!==all.length)
    throw new Error("Steam IDs ausentes ou duplicados nas atribuições Awpy.");
  const players=raw as AwpyPlayer[];
  const mapped=new Map(players.map(p=>[p.steamId,p]));
  if(all.some(id=>!mapped.has(id)))
    throw new Error("Steam ID informado não aparece no relatório Awpy.");
  const avg=(ids:string[],column:"adr"|"kast")=>{
    const values=ids.flatMap(id=>{
      const v=mapped.get(id)?.[column];
      return typeof v==="number"&&Number.isFinite(v)?[v]:[];
    });
    return values.length>=5?
      Math.round(values.reduce((s,n)=>s+n,0)/values.length*100)/100:null;
  };
  return {team1SteamIds:team1,team2SteamIds:team2,
    adr1:avg(team1,"adr"),adr2:avg(team2,"adr"),
    kast1:avg(team1,"kast"),kast2:avg(team2,"kast")};
}
