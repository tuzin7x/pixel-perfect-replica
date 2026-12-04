import { createHash, createHmac } from "node:crypto";
import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { parseCitoRanking } from "../src/lib/cito-rankings";
import { applyMarketFrame, parseMarketFrames } from "../src/lib/polymarket/ws-market";
import type { CLOBBook } from "../src/lib/polymarket/market-data";

const credentials = process.env.CREDENTIALS_DIRECTORY;
if (!credentials) throw new Error("Credenciais do 7x indisponíveis");
const [key, secret] = await Promise.all(["cito-key", "jwt"].map(async name =>
  (await readFile(join(credentials, name), "utf8")).trim()));
const upstream = "https://api.citoapi.com/api/v1/cs2";
const headers = { "x-api-key": key };

function token() {
  const exp = Math.floor(Date.now() / 1000) + 120;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({ role: "service_role", exp });
  return unsigned + "." + createHmac("sha256", secret).update(unsigned).digest("base64url");
}

async function rpc(name: string, body: object, prefix = "sevenx_cito_") {
  const response = await fetch("http://127.0.0.1:17300/rpc/" + prefix + name, {
    method: "POST", headers: { Authorization: "Bearer " + token(), "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(name + " HTTP " + response.status + " " + (error.code ?? ""));
  }
  return response.status === 204 ? null : response.json();
}

const label = (value: unknown, max: number) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const int = (value: unknown, max: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max ? value : null;
const flag = (value: unknown) => typeof value === "boolean" ? value : null;
const readRoundClock = (...values: unknown[]) => values.map(value => int(value,300))
  .find(value => value !== null && value > 0) ?? null;
type Pending = { name: string; body: object; timestamp: number };
const pending = new Map<string, Pending>();
const counts: Record<string, number> = {};
function enqueue(id: string, discriminator: string, date: unknown, name: string, details: object) {
  if (typeof date !== "string") return;
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 20 * 60_000) return;
  const index = id + ":" + name + ":" + discriminator;
  if ((pending.get(index)?.timestamp ?? 0) >= timestamp) return;
  pending.set(index, { name, body: { cito_match: id, captured: date, ...details }, timestamp });
}

let flushing = false;
setInterval(async () => {
  if (flushing || !pending.size) return;
  flushing = true;
  const batch = [...pending].slice(0, 20);
  for (const [index] of batch) pending.delete(index);
  try {
    await Promise.all(batch.map(async ([index, item]) => {
      try {
        if (await rpc(item.name, item.body) === true) counts[item.name] = (counts[item.name] ?? 0) + 1;
      } catch (error) {
        console.warn(String(error));
        if (!pending.has(index) && Date.now() - item.timestamp < 60_000) pending.set(index, item);
      }
    }));
  } finally { flushing = false; }
}, 700);
setInterval(() => {
  console.log("Eventos gravados", JSON.stringify(counts));
}, 60_000);

async function rankings() {
  try {
    const collected = [];
    let edition = "";
    for (let page = 1; page <= 4; page++) {
      const response = await fetch(upstream + "/rankings/world?limit=100&page=" + page, {
        headers, signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error("Ranking HTTP " + response.status);
      const result = await response.json();
      if (result.success !== true || !Array.isArray(result.data)) throw new Error("Formato do ranking inválido");
      const date = result.meta?.rankingDate ?? result.data[0]?.rankingDate;
      if (page === 1) edition = date;
      if (result.data.length && date !== edition) throw new Error("Edição do ranking mudou durante a leitura");
      collected.push(...result.data);
      if (result.data.length < 100) break;
      if (page === 4) throw new Error("Ranking excedeu o limite de leitura");
    }
    const ranking = parseCitoRanking({ success: true, data: collected, meta: { rankingDate: edition } },
      "world", new Date().toISOString());
    if (!ranking) throw new Error("Edição do ranking inválida");
    await rpc("receive_ranking", { edition: ranking.rankingDate, roster: ranking.teams.map(team => ({
      name: team.name, position: team.position, cito_id: team.teamId,
    })) });
    console.log("Ranking mundial Cito", ranking.rankingDate, ranking.teams.length);
  } catch (error) { console.warn(String(error)); }
}
void rankings();
setInterval(() => { void rankings(); }, 60 * 60_000);

const roomHost = "7x.70-34-199-35.sslip.io";
const broadcastLanguages: Record<string,string> = {
  BR:"pt",PT:"pt",US:"en",GB:"en",AR:"es",ES:"es",MX:"es",RU:"ru",UA:"uk",
  SE:"sv",NO:"no",DK:"da",FI:"fi",PL:"pl",DE:"de",FR:"fr",TR:"tr",CN:"zh",JP:"ja",KR:"ko",
};
type Broadcast = { platform:string; url:string; embed:string; channel:string; language:string|null };

function broadcastLinks(raw:string) {
  const checked=officialUrl(raw,["player.twitch.tv","player.kick.com","www.youtube.com"]);
  if(!checked)return null;
  const link=new URL(checked);
  if(link.hostname==="player.twitch.tv"&&link.pathname==="/"&&!link.searchParams.has("video")){
    const channel=link.searchParams.get("channel")?.toLowerCase();
    if(channel&&/^[a-z0-9_]{2,35}$/.test(channel))return {
      platform:"twitch",channel,url:"https://www.twitch.tv/"+channel,
      embed:"https://player.twitch.tv/?channel="+channel+"&parent="+roomHost,
    };
  }
  const kick=/^\/([a-z0-9_-]{2,55})\/?$/i.exec(link.pathname)?.[1]?.toLowerCase();
  if(link.hostname==="player.kick.com"&&kick)return {
    platform:"kick",channel:kick,url:"https://kick.com/"+kick,embed:"https://player.kick.com/"+kick,
  };
  const video=/^\/embed\/([A-Za-z0-9_-]{11})$/.exec(link.pathname)?.[1];
  if(link.hostname==="www.youtube.com"&&video)return {
    platform:"youtube",channel:"YouTube",url:"https://www.youtube.com/watch?v="+video,
    embed:"https://www.youtube.com/embed/"+video,
  };
  return null;
}

async function dust2Broadcasts(id:string){
  const match=/^cs2-match-(\d+)$/.exec(id)?.[1];
  if(!match)return [];
  const pages=[`https://www.dust2.us/matches/${match}/match`,
    `https://www.dust2.com.br/partidas/${match}/match`];
  const results=await Promise.allSettled(pages.map(async page=>{
    const response=await fetch(page,{redirect:"error",signal:AbortSignal.timeout(6500)});
    if(response.status===404)return [];
    if(!response.ok)throw new Error("Dust2 HTTP "+response.status);
    const streams: Broadcast[]=[];
    const parser=new HTMLRewriter().on(".match-stream button[data-stream-item-src][data-stream-item-count]",{
      element(el){
        const link=broadcastLinks(el.getAttribute("data-stream-item-src")??"");
        if(!link)return;
        const country=/\/([A-Z]{2})[.]gif$/.exec(el.getAttribute("data-stream-item-flag")??"")?.[1];
        streams.push({...link,channel:label(el.getAttribute("data-stream-item-title"),80)??link.channel,
          language:country?broadcastLanguages[country]??null:null});
      },
    });
    await parser.transform(response).text();
    return streams;
  }));
  const distinct=new Map<string,Broadcast>();
  for(const result of results)if(result.status==="fulfilled")for(const stream of result.value){
    const previous=distinct.get(stream.url);
    if(!previous||!previous.language)distinct.set(stream.url,stream);
  }
  if(!distinct.size&&results.some(result=>result.status==="rejected"))throw new Error("Catálogo de transmissões indisponível");
  return [...distinct.values()].slice(0,40);
}

const broadcastRefreshes = new Map<string,Promise<void>>();
function refreshBroadcasts(id:string) {
  const active = broadcastRefreshes.get(id);
  if (active) return active;
  const refresh = dust2Broadcasts(id).then(async entries => {
    await rpc("receive_broadcasts", { cito_match:id, entries });
  }).finally(() => broadcastRefreshes.delete(id));
  broadcastRefreshes.set(id,refresh);
  return refresh;
}

let takingStreamRequests = false;
const activeStreamRequests = new Set<string>();
async function updateRequestedBroadcasts() {
  const capacity = 4-activeStreamRequests.size;
  if (takingStreamRequests || capacity<=0) return;
  takingStreamRequests=true;
  try {
    const tasks = await rpc("take_streams", { capacity }) as {cito_id:string; requested_at:string}[];
    for (const task of tasks) {
      const { cito_id:id, requested_at }=task;
      if (activeStreamRequests.has(id)) continue;
      activeStreamRequests.add(id);
      void refreshBroadcasts(id).catch(async error => {
        console.warn(String(error));
        await rpc("fail_streams", { cito_match:id, requested_at });
      }).catch(error => console.warn(String(error))).finally(() => activeStreamRequests.delete(id));
    }
  } catch (error) { console.warn(String(error)); }
  finally { takingStreamRequests=false; }
}
setInterval(() => { void updateRequestedBroadcasts(); },1000);

function officialUrl(value: unknown, hosts: string[]) {
  if (typeof value !== "string" || value.length > 480) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && hosts.includes(url.hostname)
      ? url.toString() : null;
  } catch { return null; }
}

async function cito(path: string) {
  const response = await fetch(upstream + path, { headers, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Cito sala HTTP " + response.status);
  const result = await response.json();
  if (result.success !== true) throw new Error("Dados da sala Cito indisponíveis");
  return result.data;
}
let learning = false;
let checkingFacts = false;
let lastFacts = 0;
const activeMaps = new Map<string, string>();
const activeEventCoverage = new Map<string, number>();
const scopedLive = new Set<string>();
const checkingResults = new Set<string>();
const nextResultCheck = new Map<string, number>();
let resultDay = "", resultRequests = 0, resultCooldown = 0;
type MapCatalogEntry = { map: string; position: number; status: "live" | "completed" | "upcoming" };
type MapCatalog = { attempted: number; refreshed: number; entries: MapCatalogEntry[] };
const catalogs = new Map<string, MapCatalog>();
const readingCatalogs = new Set<string>();
let catalogDay = "";
let catalogRequests = 0;
let catalogCooldown = 0;
const lastEventPoll = new Map<string, number>();
const liveNames = new Map<string,Map<string,string>>();
const demoQueue = new Map<string,{id:string;map:string;attempts:number;next:number}>();
let readingDemo = false;
let eventPolling = false, eventDay = "", eventRequests = 0, eventCooldown = 0, lastBackgroundEventBatch = 0;

function killFlags(row: any) {
  const other = row.details ?? row.payload ?? {};
  return {
    ...(row.throughSmoke === true || other.throughSmoke === true ? { smoke: true } : {}),
    ...(row.headshot === true || other.headshot === true ? { headshot: true } : {}),
    ...(row.tradeKill === true || other.tradeKill === true ? { trade: true } : {}),
    ...(row.noScope === true || other.noScope === true ? { no_scope: true } : {}),
    ...(row.attackerBlind === true || other.attackerBlind === true ? { blind: true } : {}),
    ...(Number(row.penetratedObjects ?? other.penetratedObjects ?? 0) > 0 ? { penetration: true } : {}),
  };
}

function normalizeGameEvent(row: any, names: Map<string,string> | undefined) {
  const type = String(row.eventType ?? row.type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const payload = row.payload ?? {};
  const kind = ({ kill: "kill", playerkill: "kill", playerdeath: "kill", playerkilled: "kill", bombplanted: "plant",
    bombdefused: "defuse", bombexploded: "round", roundend: "round" } as Record<string, string>)[type];
  const id = label(row.eventId ?? row.id, 110);
  const occurred = row.observedAt ?? row.capturedAt;
  if (!kind || !id || typeof occurred !== "string" || !Number.isFinite(Date.parse(occurred))) return null;
  const round = int(row.logRound ?? row.round ?? payload.round, 200);
  let actor = label(row.playerNick ?? payload.playerNick ?? row.playerName ?? payload.playerName, 90);
  let subject = null;
  let extra = null;
  if (kind === "kill") {
    actor = label(row.actor?.playerName ?? row.killerNick ?? row.killerName ?? row.attackerNick ?? row.attackerName ??
      payload.killerNick ?? payload.killerName ?? payload.attackerNick ?? payload.attackerName ??
      names?.get(row.killerPlayerId ?? payload.killerPlayerId), 90);
    subject = label(row.target?.playerName ?? row.victimNick ?? row.victimName ?? payload.victimNick ?? payload.victimName ??
      names?.get(row.victimPlayerId ?? payload.victimPlayerId), 90);
    extra = label(row.weaponName ?? row.weapon ?? payload.weaponName ?? payload.weapon, 60);
    if (!subject) return null;
  } else if (kind === "round") {
    const winner = String(row.winner ?? payload.winner ?? "").toUpperCase();
    actor = label(row.winnerTeamName ?? payload.winnerTeamName, 90) ??
      (["CT","COUNTERTERRORIST","COUNTER_TERRORIST"].includes(winner) ? "CT" :
      ["T","TERRORIST"].includes(winner) ? "TR" : null);
    const reason = String(row.winType ?? payload.winType ?? "").toLowerCase().replace(/[^a-z]/g, "");
    extra = type === "bombexploded" ? "Bomba explodiu" :
      ({ targetbombed: "Bomba explodiu", bombdefused: "Bomba desarmada", targetsecured: "Tempo esgotado" } as Record<string,string>)[reason] ?? null;
  } else {
    const site = String(row.bombSite ?? payload.bombSite ?? "").toUpperCase();
    extra = /^[AB]$/.test(site) ? site : null;
  }
  return { event_key: id, kind, occurred_at: occurred, round_number: round,
    map_name: label(row.mapName ?? row.map ?? payload.mapName, 55), actor, subject, extra,
    flags: kind === "kill" ? killFlags(row) : {} };
}

const mapKey = (name:unknown) => typeof name === "string" ? name.trim().toLowerCase().replace(/^de_/,"") : "";

function finishedCitoFixture(id:string,row:any) {
  if ((row?.matchId ?? row?.id) !== id || !["completed","finished"].includes(row.status) ||
      (row.entityType && row.entityType !== "cs2_match")) return null;
  const bestOf = row.bestOf;
  if (![1,3,5,7].includes(bestOf)) return null;
  const teamIds = [row.team1Id ?? row.team1?.id ?? row.teams?.team1Id,
    row.team2Id ?? row.team2?.id ?? row.teams?.team2Id];
  if (!teamIds.every(value => typeof value === "string" && /^cs2-team-\d+$/.test(value)) ||
      teamIds[0] === teamIds[1]) return null;
  const score1 = int(row.team1Score ?? row.score?.team1,4), score2 = int(row.team2Score ?? row.score?.team2,4);
  if (score1 === null || score2 === null) return null;
  const wins = Math.floor(bestOf / 2) + 1;
  if (Math.max(score1,score2) !== wins || Math.min(score1,score2) >= wins ||
      row.winnerTeamId !== teamIds[score1 > score2 ? 0 : 1]) return null;
  return { id,status:"finished",teamIds,score1,score2 };
}

async function checkFinishedFixture(id:string) {
  const now = Date.now();
  if (!/^cs2-match-\d+$/.test(id) || now < resultCooldown || checkingResults.has(id) ||
      checkingResults.size >= 2 || now < (nextResultCheck.get(id) ?? 0)) return;
  const day = new Date(now).toISOString().slice(0,10);
  if (day !== resultDay) { resultDay = day; resultRequests = 0; }
  if (resultRequests >= 650) return;
  resultRequests++;
  checkingResults.add(id);
  nextResultCheck.set(id,now+120_000);
  try {
    const response = await fetch(upstream + "/matches/" + id, { headers, signal:AbortSignal.timeout(6000) });
    if (response.status === 429) { resultCooldown = now + 120_000; return; }
    if (!response.ok) return;
    const body = await response.json();
    const terminal = body.success === true ? finishedCitoFixture(id,body.data) : null;
    if (!terminal) return;
    await rpc("import_cito_markets",{ incoming:[],previously_linked_results:[terminal] },"sevenx_");
  } catch (error) {
    console.warn("Resultado Cito",String(error));
  } finally {
    checkingResults.delete(id);
  }
}

async function recoverActiveMap(id:string,map:string) {
  if (catalogRequests >= 1800) return;
  catalogRequests++;
  const data = await cito("/live/" + id + "/snapshots?limit=100");
  const now = Date.now();
  if (!Array.isArray(data) || now - (activeEventCoverage.get(id) ?? 0) > 120_000 ||
      !isPreviousMap(id,activeMaps.get(id) ?? "")) return;
  const snapshot = data.filter(row => row.matchId === id && mapKey(row.currentMap) === mapKey(map) &&
    now - Date.parse(row.capturedAt) <= 120_000 && now - Date.parse(row.capturedAt) >= -1000)
    .sort((a,b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))[0];
  if (!snapshot) return;
  receive({ type:"cs2.live.snapshot", data:{
    matchId:id,currentMap:snapshot.currentMap,currentRound:snapshot.currentRound,roundScore:snapshot.score,
    roundTimeSeconds:snapshot.roundTimeSeconds,bombPlanted:snapshot.bombPlanted,capturedAt:snapshot.capturedAt,
  }}, new Set([id]));
}

async function refreshMapCatalog(id: string, urgent = false) {
  const now = Date.now();
  if (now < catalogCooldown || readingCatalogs.has(id) || readingCatalogs.size >= 3 || !/^cs2-match-\d+$/.test(id)) return;
  const day = new Date(now).toISOString().slice(0, 10);
  if (day !== catalogDay) { catalogDay = day; catalogRequests = 0; }
  if (catalogRequests >= 1800) return;
  const catalog = catalogs.get(id) ?? { attempted: 0, refreshed: 0, entries: [] };
  if (now - catalog.attempted < 12_000 || (!urgent && now - catalog.refreshed < 90_000)) return;
  catalog.attempted = now;
  catalogs.set(id, catalog);
  readingCatalogs.add(id);
  catalogRequests++;
  try {
    const response = await fetch(upstream + "/live/" + id + "/maps", {
      headers, signal: AbortSignal.timeout(5000),
    });
    if (response.status === 429) { catalogCooldown = now + 120_000; return; }
    if (!response.ok) return;
    const body = await response.json();
    if (body.success !== true || !Array.isArray(body.data)) return;
    const entries: MapCatalogEntry[] = [];
    for (const row of body.data) {
      const map = label(row.mapName ?? row.map, 40);
      const position = int(row.mapNumber, 7);
      const status = row.status;
      if (row.matchId !== id || !map || !position || !/^[a-z0-9_-]+$/.test(mapKey(map)) ||
          !["live", "completed", "upcoming"].includes(status)) continue;
      entries.push({ map, position, status });
    }
    if (!entries.length || catalogs.get(id) !== catalog) return;
    catalog.entries = entries;
    await rpc("record_map_catalog", { cito_match: id, entries });
    catalog.refreshed = now;
    const active = entries.filter(entry => entry.status === "live").sort((a,b) => b.position-a.position)[0];
    if (active && isPreviousMap(id,activeMaps.get(id) ?? "")) await recoverActiveMap(id,active.map);
    if (body.data.some(row => row.matchId === id && row.status === "completed") &&
        body.data.every(row => row.matchId === id && ["completed","map_not_played"].includes(row.status))) {
      void checkFinishedFixture(id);
    }
  } catch (error) {
    console.warn("Ordem dos mapas Cito", String(error));
  } finally {
    readingCatalogs.delete(id);
  }
}

function isPreviousMap(id: string, map: string) {
  const entries = catalogs.get(id)?.entries ?? [];
  const mapPosition = entries.find(entry => mapKey(entry.map) === mapKey(map))?.position;
  return mapPosition !== undefined && entries.some(entry => entry.position > mapPosition && entry.status !== "upcoming");
}

setInterval(() => {
  const now = Date.now();
  for (const [id, seen] of activeEventCoverage) {
    if (now - seen < 120_000) void refreshMapCatalog(id);
  }
}, 5000);

async function readCompletedMap() {
  if (readingDemo || Date.now()<eventCooldown || eventRequests>2200) return;
  const next = [...demoQueue.entries()].find(([,entry])=>entry.next<=Date.now());
  if (!next) return;
  const [key,job] = next;
  readingDemo=true;
  let complete=false;
  try {
    eventRequests++;
    const maps=await cito("/matches/"+encodeURIComponent(job.id)+"/games");
    const map=Array.isArray(maps) ? maps.find(entry=>entry.matchId===job.id && entry.status==="completed"
      && mapKey(entry.map)===mapKey(job.map) && new RegExp("^"+job.id+"-map-[1-5]$").test(entry.id)) : null;
    if (!map) return;
    eventRequests++;
    const rows=await cito("/games/"+encodeURIComponent(map.id)+"/events?limit=5000");
    if (!Array.isArray(rows)) return;
    const entries=rows.filter(row=>row.type==="kill" && row.matchId===job.id && row.mapId===map.id)
      .slice(0,500).map(row=>({round_number:int(row.round,200),actor:label(row.actor?.playerName,90),
        subject:label(row.target?.playerName,90),extra:label(row.weapon,60),flags:killFlags(row)}));
    if (!entries.length) return;
    await rpc("enrich_demo_kills",{cito_match:job.id,stage_map:job.map,entries});
    complete=true;
  } catch (error) {
    console.warn("Detalhes do mapa",String(error));
  } finally {
    job.attempts++;
    if (complete || job.attempts>=3) demoQueue.delete(key);
    else job.next=Date.now()+job.attempts*120000;
    readingDemo=false;
  }
}
setInterval(()=>{void readCompletedMap();},25000);

async function pollGameEvents() {
  const now = Date.now();
  if (eventPolling || now < eventCooldown || !activeEventCoverage.size) return;
  const day = new Date(now).toISOString().slice(0,10);
  if (day !== eventDay) { eventDay = day; eventRequests = 0; }
  if (eventRequests >= 2400) return;
  const covered = [...activeEventCoverage].filter(([id, seen]) =>
    now-seen < 180_000 && now-(lastEventPoll.get(id) ?? 0) >= 6000);
  if (!covered.length) return;
  eventPolling = true;
  try {
    const views: {cito_id: string}[] = await rpc("viewed_fixtures", {}).catch(() => []);
    const viewed = new Set(views.map(row=>row.cito_id));
    const eligible = covered.filter(([id]) => viewed.has(id) || now-(lastEventPoll.get(id) ?? 0) >= 24000)
      .sort(([a],[b]) => (lastEventPoll.get(a) ?? 0)-(lastEventPoll.get(b) ?? 0));
    const priority = eligible.filter(([id])=>viewed.has(id));
    const background = now-lastBackgroundEventBatch>=8000 ? eligible.filter(([id])=>!viewed.has(id)) : [];
    // Keep one slot for backlogged rooms, so concurrent viewers cannot starve the archive.
    const candidates = (background.length ? [...priority.slice(0,2),...background] : priority)
      .slice(0, Math.min(3,2400-eventRequests));
    if(candidates.some(([id])=>!viewed.has(id)))lastBackgroundEventBatch=now;
    eventRequests += candidates.length;
    await Promise.allSettled(candidates.map(async ([id]) => {
      lastEventPoll.set(id, now);
      const response = await fetch(upstream + "/live/" + encodeURIComponent(id) + "/events?limit=500", {
        headers, signal: AbortSignal.timeout(7000),
      });
      const raw = response.headers.get("x-cito-credits-remaining");
      if (response.status === 429 || (raw !== null && Number(raw) < 25000)) eventCooldown = Date.now()+30*60_000;
      if (!response.ok) return;
      const body = await response.json();
      if (body.success !== true || !Array.isArray(body.data?.events)) return;
      const entries = body.data.events.slice(-500).map((row:unknown)=>normalizeGameEvent(row,liveNames.get(id))).filter(Boolean);
      if (entries.length) await rpc("receive_game_events",{ cito_match:id, entries });
    }));
  } finally { eventPolling = false; }
}
setInterval(() => { void pollGameEvents(); }, 3000);
async function updateMatchFacts() {
  if (checkingFacts || Date.now() - lastFacts < 10_000) return;
  checkingFacts = true;
  lastFacts = Date.now();
  try {
    const list = await cito("/live");
    if (!Array.isArray(list)) return;
    const stillLive = new Set(list.map(match => match.matchId ?? match.id));
    const missing = [...scopedLive].filter(id => !stillLive.has(id) && Date.now() >= (nextResultCheck.get(id) ?? 0))
      .sort((a,b) => (nextResultCheck.get(a) ?? 0) - (nextResultCheck.get(b) ?? 0));
    for (const id of missing.slice(0,2)) void checkFinishedFixture(id);
    const entries = list.slice(0, 60).flatMap(match => {
      const id = match.matchId ?? match.id;
      if (typeof id !== "string" || !/^cs2-match-\d+$/.test(id)) return [];
      const teams = match.teams ?? {};
      return [{
        id, score1: int(match.score?.team1 ?? match.team1Score, 5),
        score2: int(match.score?.team2 ?? match.team2Score, 5),
        logo1: teams.team1LogoIsPlaceholder ? null : officialUrl(teams.team1DarkUiLogoUrl ?? teams.team1LogoUrl, ["api.citoapi.com"]),
        logo2: teams.team2LogoIsPlaceholder ? null : officialUrl(teams.team2DarkUiLogoUrl ?? teams.team2LogoUrl, ["api.citoapi.com"]),
      }];
    });
    if (entries.length) await rpc("receive_match_facts", { entries });
  } catch (error) { console.warn(String(error)); }
  finally { checkingFacts = false; }
}
void updateMatchFacts();
setInterval(() => { void updateMatchFacts(); }, 65_000);
async function updateRoomMetadata() {
  if (learning) return;
  learning = true;
  try {
    const [work] = await rpc("room_work", {});
    if (!work) return;
    const portraits=async () => {
      if (!work.player_ids.length) return;
      const ids: string[] = work.player_ids;
      const profiles = await cito("/players?ids=" + encodeURIComponent(ids.join(",")));
      if (!Array.isArray(profiles)) throw new Error("Formato dos perfis da Cito inválido");
      const byId = new Map(profiles.map(profile => [profile.id, profile]));
      const entries = ids.filter(id => byId.has(id)).map(id => {
        const profile = byId.get(id);
        return { id, url: profile.imageIsPlaceholder === true ? null : officialUrl(profile.imageUrl, ["api.citoapi.com"]) };
      });
      if (entries.length) await rpc("receive_portraits", { entries });
    };
    await Promise.allSettled([portraits().catch(error=>console.warn(String(error))),
      ...work.match_ids.map((id: string) => refreshBroadcasts(id).catch(error => console.warn(String(error))))]);
  } catch (error) { console.warn(String(error)); }
  finally { learning = false; }
}
void updateRoomMetadata();
setInterval(() => { void updateRoomMetadata(); }, 65_000);

let preparingArt=false;
const artFailures=new Map<string,number>();
async function prepareTeamArt() {
  if (preparingArt) return;
  preparingArt=true;
  try {
    const packagePath="/opt/7x-intelligence/logo-tools/node_modules/sharp/lib/index.js";
    const {default:sharp}=await import(packagePath);
    const rows=await rpc("pending_art",{});
    const selected=rows.filter((row:any)=>(artFailures.get(row.remote_url)??0)<Date.now()).slice(0,6);
    await Promise.allSettled(selected.map(async (item:any)=>{
      try {
        const url=officialUrl(item.remote_url,["api.citoapi.com"]);
        if(!url||!/^https:\/\/api\.citoapi\.com\/(?:img\/m\/|api\/v1\/public\/images\/)\S+$/.test(url))return;
        const asset=createHash("sha256").update(url).digest("hex")+".png";
        const destination=join("/var/www/7x-team-logos",asset);
        if(!await Bun.file(destination).exists()){
          const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(6000)});
          if(!response.ok||!response.body)throw new Error("Imagem indisponível");
          const reader=response.body.getReader();
          const chunks=[];let total=0;
          while(true){
            const chunk=await reader.read();if(chunk.done)break;
            total+=chunk.value.length;
            if(total>512000){await reader.cancel();throw new Error("Imagem acima do limite");}
            chunks.push(chunk.value);
          }
          const temporary=destination+"."+crypto.randomUUID()+".tmp";
          await sharp(Buffer.concat(chunks),{limitInputPixels:4000000,density:72}).resize(80,80,{
            fit:"contain",background:"#00000000"}).png().toFile(temporary);
          await rename(temporary,destination);
        }
        await rpc("save_art",{team:item.team_id,url:item.remote_url,asset});
      }catch{artFailures.set(item.remote_url,Date.now()+5*60_000);}
    }));
  } catch (error) { console.warn("Logos 7x",String(error)); }
  finally { preparingArt=false; }
}
void prepareTeamArt();
setInterval(() => { void prepareTeamArt(); },12000);

function receive(value: any, rooms: Set<string>) {
  const data = value.data ?? value.match ?? value;
  const id = data.matchId ?? value.matchId;
  if (!rooms.has(id)) return;
  if (!["cs2.live.snapshot", "cs2.live.update", "cs2.live.players"].includes(value.type)) return;
  const rawMap = data.map ?? data.currentMap;
  const map = label(typeof rawMap === "object" ? rawMap?.name : rawMap, 40);
  const round = int(data.currentRound, 200);
  if (map === null || round === null) return;
  activeEventCoverage.set(id, Date.now());
  if (!catalogs.has(id)) void refreshMapCatalog(id, true);
  if (isPreviousMap(id, map)) return;
  if (mapKey(activeMaps.get(id)) !== mapKey(map)) {
    void refreshMapCatalog(id, true);
    const previous = activeMaps.get(id);
    if (previous && mapKey(previous)!==mapKey(map) && /^cs2-match-\d+$/.test(id) && demoQueue.size<60) {
      demoQueue.set(id+":"+previous,{id,map:previous,attempts:0,next:Date.now()+60000});
    }
    activeMaps.set(id, map);
    void updateMatchFacts();
  }
  const score1 = int(data.roundScore?.team1 ?? (value.type === "cs2.live.update" ? data.team1Score : null), 200);
  const score2 = int(data.roundScore?.team2 ?? (value.type === "cs2.live.update" ? data.team2Score : null), 200);
  const bombState = data.bomb ?? data.game?.bomb;
  const bombSite = String(bombState?.site ?? data.bombSite ?? "").toUpperCase();
  if (score1 !== null && score2 !== null) enqueue(id, "", data.capturedAt, "receive_live", {
    map_name: map, current_round: round, score1, score2, bomb: flag(data.bombPlanted),
    round_time: readRoundClock(data.roundTimeSeconds,data.roundTimeLeft,data.game?.clockSeconds),
    bomb_status: data.bombPlanted === true ? {
      time: int(bombState?.timeLeftSeconds ?? bombState?.secondsRemaining ?? data.bombTimeLeftSeconds,60),
      defusing: flag(bombState?.defusing ?? data.isDefusing),
      defuse_time: int(bombState?.defuseTimeLeftSeconds ?? data.defuseTimeLeftSeconds,15),
      defuser: label(bombState?.defuserName ?? data.defuserName,70),
      site: /^[AB]$/.test(bombSite) ? bombSite : null,
    } : null,
  });
  if (!Array.isArray(data.players)) return;
  const roster = data.players.slice(0, 20).filter((p: any) => p && label(p.nickname, 80)).map((p: any) => ({
    id: typeof p.id === "string" && /^cs2-player-[0-9]+$/.test(p.id) ? p.id : null,
    nickname: label(p.nickname, 80), team_id: label(p.teamId, 50), side: label(p.side, 10), alive: flag(p.alive),
    hp: int(p.hp, 100), kills: int(p.kills, 200), deaths: int(p.deaths, 200), assists: int(p.assists, 200),
    money: int(p.money, 100000), weapon: label(p.weapon, 48), armor: int(p.armor,100),
    helmet: flag(p.helmet), defuse_kit: flag(p.hasDefuseKit), rounds_played: int(p.roundsPlayed,200),
    adr: typeof p.adr==="number" && p.adr>=0 && p.adr<=500 ? p.adr : null,
    kast: typeof p.kast==="number" && p.kast>=0 && p.kast<=100 ? p.kast : null,
    rating: typeof p.rating==="number" && p.rating>=0 && p.rating<=10 ? p.rating : null,
  }));
  if (roster.length) {
    const names = liveNames.get(id) ?? new Map<string,string>();
    for (const p of roster) if (p.id && p.nickname) names.set(p.id,p.nickname);
    liveNames.set(id,names);
    enqueue(id, "", data.capturedAt, "receive_players", { stage_map: map, stage_round: round, roster });
  }
}

async function connect() {
  const ws = new WebSocket("wss://api.citoapi.com/api/v1/cs2/live/ws", { headers });
  const rooms = new Set<string>();
  let ready = false;
  let updating = false;
  let lastMessage = Date.now();
  async function update() {
    if (!ready || updating || ws.readyState !== WebSocket.OPEN) return;
    updating = true;
    try {
      const data = await rpc("live_rooms", {});
      if (ws.readyState !== WebSocket.OPEN) return;
      const scoped = data as { cito_id:string; status?:string }[];
      const next = new Set<string>(scoped.map(row => row.cito_id));
      const removed = [...rooms].filter(id => !next.has(id));
      const added = [...next].filter(id => !rooms.has(id));
      if (removed.length) ws.send(JSON.stringify({ action: "unsubscribe", rooms: removed.map(id => "match:" + id) }));
      removed.forEach(id => activeMaps.delete(id));
      removed.forEach(id => { activeEventCoverage.delete(id); lastEventPoll.delete(id); });
      removed.forEach(id => liveNames.delete(id));
      removed.forEach(id => catalogs.delete(id));
      removed.forEach(id => nextResultCheck.delete(id));
      if (added.length) ws.send(JSON.stringify({ action: "subscribe", rooms: added.map(id => "match:" + id), odds: false }));
      rooms.clear();
      next.forEach(id => rooms.add(id));
      scopedLive.clear();
      scoped.forEach(row => { if (row.status === "live") scopedLive.add(row.cito_id); });
      if (removed.length || added.length) console.log("Salas solicitadas", rooms.size);
    } catch (error) { console.warn(String(error)); }
    finally { updating = false; }
  }
  ws.addEventListener("message", event => {
    lastMessage = Date.now();
    try {
      const value = JSON.parse(String(event.data));
      if (value.type === "ready") {
        ready = true;
        console.log("Cito conectado", JSON.stringify({ delaySeconds: value.delay_seconds ?? value.delaySeconds ?? null }));
        void update();
      } else if (value.type === "subscribed") {
        console.log("Assinatura Cito confirmada");
      } else if (value.type === "error") {
        console.warn("Cito recusou uma mensagem", label(value.code ?? value.error?.code, 40));
        ws.close();
      } else receive(value, rooms);
    } catch { console.warn("Mensagem inválida da Cito"); }
  });
  const heartbeat = setInterval(() => {
    if (Date.now() - lastMessage > 90_000) ws.close();
    else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ action: "ping" }));
    void update();
  }, 25_000);
  await new Promise<void>(resolve => {
    ws.addEventListener("close", ({ code }) => { console.log("Cito desconectado", code); resolve(); }, { once: true });
    ws.addEventListener("error", () => { ws.close(); resolve(); }, { once: true });
  });
  clearInterval(heartbeat);
  return ready;
}

type PolyMarket = { cito_id: string; condition: string; market: string; token1: string; token2: string };

function askOdds(book: CLOBBook) {
  const ask = (book.asks ?? []).reduce((best, level) => {
    const value = Number(level.price);
    return Number(level.size)>0 && value>0 && value<1 ? Math.min(best,value) : best;
  },1);
  if (ask >= 1) return null;
  const decimal = Math.min(1000,Math.round(10000 / ask) / 10000);
  return decimal > 1 ? decimal : null;
}

async function connectPolymarket() {
  const rows = await rpc("poly_books", {}) as { cito_id: string; books: Omit<PolyMarket,"cito_id">[] }[];
  const entries = rows.flatMap(row => row.books.map(book => ({ ...book,cito_id:row.cito_id })))
    .filter(book => /^\d{30,95}$/.test(book.token1) && /^\d{30,95}$/.test(book.token2)
      && /^0x[0-9a-f]{64}$/.test(book.condition) && /^(h2h|map_h2h_[1-5])$/.test(book.market))
    .sort((a,b) => a.condition.localeCompare(b.condition));
  if (!entries.length) return false;
  const books = new Map<string,CLOBBook>();
  const routes = new Map<string,PolyMarket>();
  const resolved = new Set<string>();
  for (const entry of entries) { routes.set(entry.token1,entry); routes.set(entry.token2,entry); }
  const tokens = new Set(routes.keys());
  const ws = new WebSocket("wss://ws-subscriptions-clob.polymarket.com/ws/market");
  let opened = false,lastFrame = Date.now();
  ws.addEventListener("open", () => {
    opened = true;
    ws.send(JSON.stringify({type:"market",assets_ids:[...tokens],custom_feature_enabled:true}));
    console.log("Polymarket conectado",entries.length,"mercados",tokens.size,"tokens");
  });
  ws.addEventListener("message", event => {
    lastFrame=Date.now();
    const changed = new Set<PolyMarket>();
    for (const frame of parseMarketFrames(event.data)) {
      if (frame.event_type === "market_resolved") {
        const condition = frame.market ?? frame.condition_id;
        const matched = entries.find(entry => entry.condition === condition);
        if (matched) { resolved.add(matched.condition); changed.add(matched); }
        continue;
      }
      for (const id of applyMarketFrame(books,frame,tokens,lastFrame)) {
        const market = routes.get(id);
        if (market) changed.add(market);
      }
    }
    for (const market of changed) {
      const closed = resolved.has(market.condition);
      const a = books.get(market.token1),b = books.get(market.token2);
      if (!closed && (!a || !b)) continue;
      const odds1 = !closed && a ? askOdds(a) : null, odds2 = !closed && b ? askOdds(b) : null;
      enqueue(market.cito_id,market.market,new Date(lastFrame).toISOString(),"receive_poly_quote",{
        market_key:market.market,condition_key:market.condition,price1:odds1,price2:odds2,
        quote_status:closed?"closed":odds1!==null||odds2!==null?"open":"suspended",
      });
    }
  });
  const heartbeat=setInterval(() => {
    if (Date.now()-lastFrame>38_000) ws.close();
    else if (ws.readyState===WebSocket.OPEN) ws.send("PING");
  },9500);
  const routesCheck=setInterval(async () => {
    try {
      const next=await rpc("poly_books",{});
      const signature=(data: typeof rows) => JSON.stringify(data.map(row=>row.cito_id+":"+JSON.stringify(row.books)).sort());
      if (signature(next)!==signature(rows)) ws.close();
    } catch { /* Keep the socket during a brief database interruption. */ }
  },25_000);
  await new Promise<void>(resolve => {
    ws.addEventListener("close",()=>resolve(),{once:true});
    ws.addEventListener("error",()=>{ws.close();resolve();},{once:true});
  });
  clearInterval(heartbeat);
  clearInterval(routesCheck);
  return opened;
}

async function followPolymarket() {
  let delay=1000;
  while (true) {
    try { delay = (await connectPolymarket()) ? 1500 : Math.min(delay*2,25000); }
    catch (error) { console.warn(String(error)); delay=Math.min(delay*2,25000); }
    await Bun.sleep(delay);
  }
}
void followPolymarket();

let wait = 1000;
while (true) {
  const didConnect = await connect();
  wait = didConnect ? 4000 : Math.min(wait * 2, 60000);
  await Bun.sleep(wait);
}
