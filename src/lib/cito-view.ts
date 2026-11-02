/** Defensive view models for CitoAPI's documented CS2 live response shapes. */
export type Raw = unknown;
type RecordValue = Record<string, unknown>;
export const obj = (x: Raw): RecordValue =>
  x && typeof x === "object" && !Array.isArray(x) ? x as RecordValue : {};
export const list = (x: Raw): unknown[] => Array.isArray(x) ? x : [];
export const str = (x: Raw): string | null =>
  typeof x === "string" && x.trim() ? x.slice(0, 180).trim() : null;
export const num = (x: Raw): number | null =>
  typeof x === "number" && Number.isFinite(x) ? x : null;
export const label = (x: Raw, fallback = "Não informado"): string => str(x) ?? fallback;
const number = (a: Raw,b: Raw): number | null => num(a) ?? num(b);
export const safePlayerImage = (value: unknown): string | null => {
  const url = str(value);
  return url && /^https:\/\/api\.citoapi\.com\/api\/v1\/public\/images\/cs2\/[a-z0-9/_-]+\.(?:webp|png|jpe?g)$/i.test(url) ? url : null;
};
export const readableMap = (map: string | null): string =>
  map ? map.replace(/^de_/,"").replace(/^./,s=>s.toUpperCase()) : "Mapa não informado";

export type CitoSummary = {
  id: string | null; event: string | null; status: string | null;
  team1: string; team2: string; team1Id: string | null; team2Id: string | null;
  logo1: string | null; logo2: string | null; score1: number | null; score2: number | null;
  mapScore1: number | null; mapScore2: number | null; map: string | null;
  round: number | null; bestOf: number | null; updatedAt: string | null;
};
export function citoSummary(raw: Raw): CitoSummary {
  const d = obj(raw), teams = obj(d["teams"]), score = obj(d["score"]),
    mapScore = obj(d["currentMapScore"]), meta = obj(d["meta"]);
  const safeLogo = (x: Raw): string | null => {
    const s = str(x);
    return s && /^https:\/\/api\.citoapi\.com\/api\/v1\/public\/images\//i.test(s) ? s : null;
  };
  return {
    id: str(d["matchId"]) ?? str(d["id"]),
    event: str(d["eventName"]) ?? str(obj(d["event"])["name"]),
    status: str(d["status"]),
    team1: label(d["team1Name"] ?? teams["team1Name"],"Equipe 1"),
    team2: label(d["team2Name"] ?? teams["team2Name"],"Equipe 2"),
    team1Id: str(d["team1Id"] ?? teams["team1Id"]),
    team2Id: str(d["team2Id"] ?? teams["team2Id"]),
    logo1: safeLogo(teams["team1LogoUrl"] ?? d["team1LogoUrl"]),
    logo2: safeLogo(teams["team2LogoUrl"] ?? d["team2LogoUrl"]),
    score1: number(score["team1"],d["team1Score"]),
    score2: number(score["team2"],d["team2Score"]),
    mapScore1: number(mapScore["team1"],d["currentMapScore1"]),
    mapScore2: number(mapScore["team2"],d["currentMapScore2"]),
    map: str(d["currentMap"]),
    round: num(d["currentRound"]),
    bestOf: num(d["bestOf"]),
    updatedAt: str(d["lastSyncedAt"]) ?? str(meta["updatedAt"]),
  };
}

export type CitoRound = {
  round: number; winnerTeam: string | null; winnerTeamId: string | null;
  side: string | null; reason: string | null; endedAt: string | null;
};
export type CitoMap = {
  index: number; name: string; status: string | null; score1: number | null;
  score2: number | null; complete: boolean | null; missing: number[];
  rounds: CitoRound[];
};
export function citoMaps(raw: Raw): CitoMap[] {
  const root = obj(raw);
  const rows = list(root["mapRounds"]);
  return rows.slice(0,7).map((value,index)=>{
    const map = obj(value);
    const rounds: CitoRound[] = list(map["rounds"]).slice(0,70).flatMap((r):CitoRound[]=>{
      const item = obj(r), round = num(item["round"]);
      if (round === null) return [];
      return [{
        round, winnerTeam: str(item["winnerTeamName"]),
        winnerTeamId: str(item["winnerTeamId"]),
        side: str(item["winnerSide"]), reason: str(item["winReason"]),
        endedAt: str(item["endedAt"]),
      }];
    });
    return {
      index: num(map["mapNumber"]) ?? index+1,
      name: readableMap(str(map["mapName"])),
      status: str(map["status"]),
      score1: num(map["team1Score"]), score2: num(map["team2Score"]),
      complete: typeof map["complete"]==="boolean" ? map["complete"] : null,
      missing: list(map["missingRounds"]).filter((v):v is number=>typeof v==="number"&&Number.isFinite(v)),
      rounds: rounds.sort((a,b)=>a.round-b.round),
    };
  }).sort((a,b)=>a.index-b.index);
}

export type CitoTeamLive = {
  id: string|null; name: string; side: string|null; mapScore:number|null;
  seriesScore:number|null; alive:number|null; money:number|null; equipment:number|null;
};
export type CitoPlayer = {
  id: string|null; teamId:string|null; nick:string; imageUrl:string|null; side:string|null; alive:boolean|null;
  kills:number|null; deaths:number|null; assists:number|null; adr:number|null; kast:number|null;
  rating:number|null; money:number|null; hp:number|null; headshots:number|null;
  entryKills:number|null; entryDeaths:number|null; weapon:string|null;
};
export type CitoScoreboard = {
  map:string|null; round:number|null; phase:string|null; bombState:string|null;
  bombSite:string|null; ctScore:number|null; tScore:number|null; clock:number|null;
  teams:CitoTeamLive[]; players:CitoPlayer[]; updatedAt:string|null;
};
export function citoPlayers(raw: Raw): CitoPlayer[] {
  const d=obj(raw);
  return list(d["players"]).slice(0,30).map(value=>{
    const p=obj(value);
    return {
      id:str(p["playerId"]) ?? str(p["id"]),
      teamId:str(p["teamId"]), nick: label(p["nickname"] ?? p["nick"] ?? p["name"],"Jogador"),
      imageUrl:safePlayerImage(p["imageUrl"] ?? p["playerImageUrl"] ?? p["avatarUrl"]),
      side:str(p["side"]), alive: typeof p["alive"]==="boolean" ? p["alive"] : null,
      kills:num(p["kills"]), deaths:num(p["deaths"]), assists:num(p["assists"]),
      adr:num(p["adr"]), kast:num(p["kast"]), rating:num(p["rating"]),
      money:num(p["money"]),hp:num(p["hp"]),headshots:num(p["headshots"]),
      entryKills:num(p["entryKills"]),entryDeaths:num(p["entryDeaths"]),
      weapon:str(p["weapon"]),
    };
  }).sort((a,b)=>(b.kills??-1)-(a.kills??-1));
}
export function citoScoreboard(raw: Raw):CitoScoreboard {
  const d=obj(raw), game=obj(d["game"]),bomb=obj(game["bomb"]),
    score=obj(game["score"]),meta=obj(d["meta"]);
  return {
    map:str(game["map"]),round:num(game["round"]),phase:str(game["phase"]),
    bombState:str(bomb["state"]),bombSite:str(bomb["site"]),
    ctScore:num(score["ct"]),tScore:num(score["t"]),clock:num(game["clockSeconds"]),
    teams:list(d["teams"]).slice(0,2).map(value=>{
      const team=obj(value);
      return {
        id:str(team["id"]),name:label(team["name"],"Equipe"),
        side:str(team["side"]),mapScore:num(team["mapScore"]),
        seriesScore:num(team["score"]),alive:num(team["playersAlive"]),
        money:num(team["money"]),equipment:num(team["equipmentValue"]),
      };
    }),
    players:citoPlayers(d),
    updatedAt:str(meta["updatedAt"]),
  };
}
export type CitoVeto = {
  order:number; map:string; action:string; team:string|null;
};
export function citoVeto(raw: Raw):{status:string|null;steps:CitoVeto[]} {
  const d=obj(raw);
  return {
    status:str(d["vetoStatus"]),
    steps:list(d["vetoOrder"]).slice(0,14).map((x,index)=>{
      const v=obj(x);
      return {
        order:num(v["order"])??index+1,
        map:readableMap(str(v["mapName"])??str(v["map"])),
        action:label(v["action"],"ação"),
        team:str(v["teamName"]),
      };
    }).sort((a,b)=>a.order-b.order),
  };
}
/** Organizer's public watch link from a Cito official broadcast record. */
export function citoOfficialStream(raw: Raw): {platform:string;watchUrl:string}|null {
  const source=obj(obj(raw)["streams"]);
  const official=obj(source["official"]);
  const platform=str(official["platform"])?.toLowerCase();
  const channel=str(official["channel"]);
  const videoId=str(official["videoId"]);
  const safeChannel=!!channel && /^[A-Za-z0-9_-]{2,35}$/.test(channel);
  if(platform==="twitch" && safeChannel) return {
    platform:"Twitch",watchUrl:"https://www.twitch.tv/"+channel,
  };
  if(platform==="kick" && safeChannel) return {
    platform:"Kick",watchUrl:"https://kick.com/"+channel,
  };
  if(platform==="youtube" && videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return {
    platform:"YouTube",watchUrl:"https://www.youtube.com/watch?v="+videoId,
  };
  return null;
}

export const display = (v:number|null,suffix="")=>v===null?"—":String(v)+suffix;
export const pct=(v:number|null):string =>v===null?"—":(v*100).toFixed(0)+"%";
export const cleanTeamName=(v:string):string=>v.toLowerCase().replace(/[^a-z0-9]/g,"").replace(/^(the)/,"");
export function sameMatchTeams(a:string,b:string,c:string,d:string):boolean {
  const x=cleanTeamName(a),y=cleanTeamName(b),u=cleanTeamName(c),v=cleanTeamName(d);
  return x.length>1 && y.length>1 && ((x===u&&y===v)||(x===v&&y===u));
}
