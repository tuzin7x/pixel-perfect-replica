import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCitoRanking } from "../src/lib/cito-rankings";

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

async function rpc(name: string, body: object) {
  const response = await fetch("http://127.0.0.1:17300/rpc/sevenx_cito_" + name, {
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
const price = (value: unknown) => {
  const number = typeof value === "string" || typeof value === "number" ? Number(value) : 0;
  return number > 1 && number <= 1000 ? number : null;
};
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
const videoPlatforms = new Map([
  ["twitch", { embed: "player.twitch.tv", watch: ["www.twitch.tv", "twitch.tv"] }],
  ["youtube", { embed: "www.youtube.com", watch: ["www.youtube.com", "youtube.com", "youtu.be"] }],
  ["kick", { embed: "player.kick.com", watch: ["kick.com", "www.kick.com"] }],
]);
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
async function updateMatchFacts() {
  if (checkingFacts || Date.now() - lastFacts < 10_000) return;
  checkingFacts = true;
  lastFacts = Date.now();
  try {
    const list = await cito("/live");
    if (!Array.isArray(list)) return;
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
    if (work.player_ids.length) {
      const ids: string[] = work.player_ids;
      const profiles = await cito("/players?ids=" + encodeURIComponent(ids.join(",")));
      if (!Array.isArray(profiles)) throw new Error("Formato dos perfis da Cito inválido");
      const byId = new Map(profiles.map(profile => [profile.id, profile]));
      const entries = ids.filter(id => byId.has(id)).map(id => {
        const profile = byId.get(id);
        return { id, url: profile.imageIsPlaceholder === true ? null : officialUrl(profile.imageUrl, ["api.citoapi.com"]) };
      });
      if (entries.length) await rpc("receive_portraits", { entries });
    }
    await Promise.allSettled(work.match_ids.map(async (id: string) => {
      try {
        const data = await cito("/matches/" + encodeURIComponent(id) + "/streams?parent=" + roomHost);
        if (!Array.isArray(data?.streams)) return;
        const entries = data.streams.slice(0, 40).flatMap((stream: any) => {
          const platform = videoPlatforms.get(stream.platform);
          if (!platform || stream.kind === "clip" || stream.kind === "video") return [];
          const url = officialUrl(stream.url, platform.watch);
          const embed = officialUrl(stream.embedUrl, [platform.embed]);
          if (!url || !embed || stream.platform === "youtube" && !new URL(embed).pathname.startsWith("/embed/")) return [];
          return [{ platform: stream.platform, url, embed, channel: label(stream.label ?? stream.channel, 80),
            language: label(stream.language, 16), official: stream.official === true }];
        });
        await rpc("receive_broadcasts", { cito_match: id, entries });
      } catch (error) { console.warn(String(error)); }
    }));
  } catch (error) { console.warn(String(error)); }
  finally { learning = false; }
}
void updateRoomMetadata();
setInterval(() => { void updateRoomMetadata(); }, 65_000);

function receive(value: any, rooms: Set<string>) {
  const data = value.data ?? value.match ?? value;
  const id = data.matchId ?? value.matchId;
  if (!rooms.has(id)) return;
  if (value.type === "cs2.odds.updated" || value.type === "cs2.odds.snapshot") {
    const quotes = Array.isArray(data.odds) ? data.odds : Array.isArray(value.data) ? value.data : [data];
    for (const quote of quotes) {
      if (quote.matchId && quote.matchId !== id) continue;
      if (typeof quote.market !== "string" || !/^(h2h|map_h2h_[1-5])$/.test(quote.market)) continue;
      if (!["open", "suspended", "closed"].includes(quote.marketStatus)) continue;
      const provider = label(quote.provider ?? quote.bookmaker, 36)?.toLowerCase().replace(/[^a-z0-9_]/g, "_") ?? "cito";
      const captured = quote.sourceTimestamp ?? quote.capturedAt;
      enqueue(id, quote.market + ":" + provider, captured, "receive_odds", {
        market_key: quote.market, provider_key: provider, price1: price(quote.team1Odds),
        price2: price(quote.team2Odds), quote_status: quote.marketStatus,
      });
    }
    return;
  }
  if (!["cs2.live.snapshot", "cs2.live.update", "cs2.live.players"].includes(value.type)) return;
  const rawMap = data.map ?? data.currentMap;
  const map = label(typeof rawMap === "object" ? rawMap?.name : rawMap, 40);
  const round = int(data.currentRound, 200);
  if (map === null || round === null) return;
  if (activeMaps.get(id) !== map) {
    activeMaps.set(id, map);
    void updateMatchFacts();
  }
  const score1 = int(data.roundScore?.team1 ?? (value.type === "cs2.live.update" ? data.team1Score : null), 200);
  const score2 = int(data.roundScore?.team2 ?? (value.type === "cs2.live.update" ? data.team2Score : null), 200);
  if (score1 !== null && score2 !== null) enqueue(id, "", data.capturedAt, "receive_live", {
    map_name: map, current_round: round, score1, score2, bomb: flag(data.bombPlanted),
  });
  if (!Array.isArray(data.players)) return;
  const roster = data.players.slice(0, 20).filter((p: any) => p && label(p.nickname, 80)).map((p: any) => ({
    id: typeof p.id === "string" && /^cs2-player-[0-9]+$/.test(p.id) ? p.id : null,
    nickname: label(p.nickname, 80), team_id: label(p.teamId, 50), side: label(p.side, 10), alive: flag(p.alive),
    hp: int(p.hp, 100), kills: int(p.kills, 200), deaths: int(p.deaths, 200), assists: int(p.assists, 200),
    money: int(p.money, 100000), weapon: label(p.weapon, 40),
  }));
  if (roster.length) enqueue(id, "", data.capturedAt, "receive_players", { stage_map: map, stage_round: round, roster });
}

async function connect() {
  const ws = new WebSocket("wss://api.citoapi.com/api/v1/cs2/live/ws", { headers });
  const rooms = new Set<string>();
  let ready = false;
  let odds = false;
  let updating = false;
  let lastMessage = Date.now();
  async function update() {
    if (!ready || updating || ws.readyState !== WebSocket.OPEN) return;
    updating = true;
    try {
      const data = await rpc("live_rooms", {});
      if (ws.readyState !== WebSocket.OPEN) return;
      const next = new Set<string>(data.map((row: { cito_id: string }) => row.cito_id));
      const removed = [...rooms].filter(id => !next.has(id));
      const added = [...next].filter(id => !rooms.has(id));
      if (removed.length) ws.send(JSON.stringify({ action: "unsubscribe", rooms: removed.map(id => "match:" + id) }));
      removed.forEach(id => activeMaps.delete(id));
      if (added.length) ws.send(JSON.stringify({ action: "subscribe", rooms: added.map(id => "match:" + id), odds }));
      rooms.clear();
      next.forEach(id => rooms.add(id));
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
        odds = value.odds?.enabled === true;
        console.log("Cito conectado", JSON.stringify({ odds, delaySeconds: value.delay_seconds ?? value.delaySeconds ?? null }));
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

let wait = 1000;
while (true) {
  const didConnect = await connect();
  wait = didConnect ? 4000 : Math.min(wait * 2, 60000);
  await Bun.sleep(wait);
}
