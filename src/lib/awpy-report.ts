/** Safe interchange contract between the local Python demo parser and the
 * authenticated website. No demo binaries, account data or arbitrary JSON. */
export type AwpyPlayer={
  name:string;steamId:string|null;
  kills:number;deaths:number;assists:number;
  adr:number|null;kast:number|null;
};
export type AwpyDemoReport={
  schemaVersion:1;matchId:string;demoSha256:string;
  mapName:string;rounds:number;kills:number;
  extractedAt:string;players:AwpyPlayer[];
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const object=(x:unknown):Record<string,unknown>|null=>
  !!x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const count=(x:unknown,max:number):x is number=>
  typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<=max;
const metric=(x:unknown,max:number):x is number|null=>
  x===null||(typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max);
export function validateAwpyDemoReport(value:unknown):AwpyDemoReport {
  const s=object(value);
  if(!s||s.schemaVersion!==1||typeof s.matchId!=="string"||
    !uuid.test(s.matchId)||typeof s.demoSha256!=="string"||
    !/^[a-f0-9]{64}$/i.test(s.demoSha256)||
    typeof s.mapName!=="string"||!/^de_[a-z0-9_]{2,40}$/i.test(s.mapName)||
    !count(s.rounds,100)||!count(s.kills,1000)||
    typeof s.extractedAt!=="string"||
    !Number.isFinite(Date.parse(s.extractedAt))||
    Date.parse(s.extractedAt)>Date.now()+5*60_000||
    !Array.isArray(s.players)||s.players.length<1||s.players.length>30)
    throw new Error("Relatório Awpy inválido ou sem vínculo de partida verificável.");
  const players:AwpyPlayer[]=s.players.map((raw:unknown)=>{
    const v=object(raw);
    if(!v||typeof v.name!=="string"||v.name.length<1||v.name.length>80||
      // eslint-disable-next-line no-control-regex -- intentionally rejects control characters in names
      !/^[^<>\r\n\u0000-\u001f]+$/.test(v.name)||
      !(v.steamId===null||(typeof v.steamId==="string"&&/^\d{16,18}$/.test(v.steamId)))||
      !count(v.kills,150)||!count(v.deaths,150)||!count(v.assists,150)||
      !metric(v.adr,1000)||!metric(v.kast,100))
      throw new Error("Estatística de jogador Awpy inválida.");
    return {name:v.name,steamId:v.steamId as string|null,
      kills:v.kills,deaths:v.deaths,assists:v.assists,
      adr:v.adr as number|null,kast:v.kast as number|null};
  });
  const steamIds=players.map(p=>p.steamId).filter((x):x is string=>Boolean(x));
  if(new Set(steamIds).size!==steamIds.length)
    throw new Error("Jogador repetido no relatório da demo.");
  return {
    schemaVersion:1,matchId:s.matchId,demoSha256:s.demoSha256.toLowerCase(),
    mapName:s.mapName.toLowerCase(),rounds:s.rounds,kills:s.kills,
    extractedAt:new Date(s.extractedAt).toISOString(),players,
  };
}
