import { createHash, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { assessSevenXSignal, type SevenXEvidence, type SevenXMode } from "../src/lib/engine/sevenx-signal.ts";
import { predictSevenXChallenger, type SportingFeatures } from "../src/lib/engine/sevenx-learning.ts";
import { sevenxLiveMap } from "../src/lib/engine/sevenx-live-map.ts";
import { seriesFromMaps } from "../src/lib/engine/live-win-prob.ts";
import { contractProbability, modelMapPrior, seriesOutcome, siblingMarket, exitValue, deathByScore, type Contract, type Market } from "../src/lib/engine/sevenx-markets.ts";
import { parseEventMarkets } from "../src/lib/polymarket/event-markets.ts";
import type { EnsembleModel } from "../src/lib/engine/ensemble.ts";
import { marketFair1, MAX_DIVERGENCE, netAsk } from "../src/lib/engine/value-ledger.ts";
import type { Entry, Closure } from "./sevenx-telegram-bank.ts";

type HistoricMatch = {won:boolean;opponent:string;stage:string|null;endsAt:string;lineup?:{id:string;name:string|null}[]};
type MapHistory = {map:string;slot:number|null;wins1:number;games1:number;wins2:number;games2:number};
export type Fixture = {
  id: string; status: "upcoming"|"live"; scheduledAt:string; team1:string; team2:string; team1Name:string; team2Name:string;
  condition:string; token1:string; token2:string; quoteOpen:boolean|null; quoteEventAt:string|null;
  stage:string|null; event:string|null; tier:string|null; format:string|null;
  citoSeenAt:string|null; prior:number|null; priorAt:string|null; priorVersion:string|null;
  eloReference:number|null;
  mlContext:{rest1:number|null;rest2:number|null;rankKnown:number;rank1:number|null;rank2:number|null}|null;
  mapHistory:MapHistory[];
  fixWallets:{at:string;wallet:string;team:string|null;kind:string;usd:number;market:string|null;reasons:string[]}[];
  map:string|null; round:number|null; round1:number|null; round2:number|null; liveAt:string|null;
  series1:number|null; series2:number|null;
  mapSlot:number|null;
  formA:number; formB:number; formSampleA:number; formSampleB:number; memory1:number; memory2:number;
  archive1:HistoricMatch[];archive2:HistoricMatch[];
  providerTeam1:string|null;providerTeam2:string|null;playersAt:string|null;
  players:(Parameters<typeof sevenxLiveMap>[0]["players"][number] & {id:string;team_id:string;nickname:string})[]|null;
  roundEvents:(Parameters<typeof sevenxLiveMap>[0]["events"][number] & {extra?:string})[];
  bomb:boolean|null;
  flow1:number|null; flow2:number|null; elite1:number|null; elite2:number|null; similar1:number|null; similar2:number|null;
  fixLevel:string|null; fixSide:"A"|"B"|null; fixScore:number|null; fixAt:string|null; fixReasons:unknown;
  trained:Partial<Record<SevenXMode,{model:EnsembleModel;featureVersion:string}>>;
  lgbm?:Partial<Record<SevenXMode,{team1Prob:number;modelVersion:string;predictedAt:string}>>;
};
type Level = {price:string;size:string};
type Book = { asset_id:string;market:string;asks:Level[];bids:Level[] };
type Gamma = { conditionId:string; closed:boolean; acceptingOrders?:boolean; clobTokenIds:string|string[]; outcomePrices:string|string[];
  events?:{slug:string}[] };
type Position = { id:string;matchId:string;conditionId:string;teamSlot:1|2;odds:number;openedAt:number;
  contract:Contract|null;tokenId:string|null;market:string;pick:string;soldCents:number|null };
type ClosedFixture = {id:string;team1:string;team2:string;winner:string;score1:number;score2:number;condition:string;
  token1:string;token2:string;endedAt:string;fixLevel:string|null;fixScore:number|null;rounds:number;
  provider1:string;provider2:string;maps:{slot:number;winner:string|null;forfeit:boolean}[]};
const modeLabels={pre_match:"Pré-match",live:"Ao vivo",fix:"Fix"} as const;
const idOf=(f:Fixture)=>createHash("sha256").update(`${f.id}:${f.condition}`).digest("hex").slice(0,32);
const stamp=(x:string|null)=>Date.parse(x??"");
const tokenPattern=/^\d{30,95}$/;
const conditionPattern=/^0x[0-9a-f]{64}$/;
const number=(n:number|null)=>n ?? 0;
const range=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,x));
const finite=(x:number|null):x is number=>typeof x==="number"&&Number.isFinite(x);
const oddsCache=new Map<string,{at:number;market:Gamma}>();
const eventCache=new Map<string,{at:number;markets:Market[]}>();
const evaluated=new Map<string,number>();
const blocked=new Set<string>();

async function gamma(condition:string,fresh=false):Promise<Gamma|null|undefined> {
  const cached=oddsCache.get(condition);
  if (!fresh&&cached&&Date.now()-cached.at<180_000) return cached.market;
  const r=await fetch(`https://gamma-api.polymarket.com/markets?condition_ids=${condition}`,{signal:AbortSignal.timeout(5000)});
  if (!r.ok) return null;
  const rows=await r.json() as Gamma[];
  let market=Array.isArray(rows)?rows.find(item=>item.conditionId?.toLowerCase()===condition):null;
  // Gamma so devolve mercado encerrado com closed=true (sem isso a liquidacao nunca via o resultado).
  if (!market&&fresh) {
    const c=await fetch(`https://gamma-api.polymarket.com/markets?condition_ids=${condition}&closed=true`,{signal:AbortSignal.timeout(5000)});
    if (!c.ok) return null;
    const closed=await c.json() as Gamma[];
    market=Array.isArray(closed)?closed.find(item=>item.conditionId?.toLowerCase()===condition):null;
    if (!market) return undefined;
  }
  if (market) {
    if (oddsCache.size>=512) oddsCache.clear();
    oddsCache.set(condition,{at:Date.now(),market});
  }
  return market??null;
}

async function secondaryMarkets(f:Fixture) {
  const cached=eventCache.get(f.condition);
  if(cached&&Date.now()-cached.at<180_000)return cached.markets;
  const base=await gamma(f.condition);
  const slug=base?.events?.[0]?.slug??"";
  if(!/^cs2-[a-z0-9-]{1,176}$/.test(slug))return [];
  const reply=await fetch("https://gamma-api.polymarket.com/events/slug/"+slug,{signal:AbortSignal.timeout(5000)});
  if(!reply.ok)return [];
  const event=await reply.json();
  if(event?.slug!==slug)return [];
  const contracts=parseEventMarkets(event);
  const primary=contracts.find(m=>m.conditionId===f.condition);
  const a=primary?.outcomes.find(o=>o.tokenId===f.token1),b=primary?.outcomes.find(o=>o.tokenId===f.token2);
  if(!a||!b)return [];
  const out=contracts.filter(m=>m.conditionId!==f.condition).map(m=>siblingMarket(m,[[a.name,f.team1Name],[b.name,f.team2Name]]))
    .filter((market):market is Market=>market!==null).slice(0,12);
  if(eventCache.size>=256)eventCache.clear();
  eventCache.set(f.condition,{at:Date.now(),markets:out});
  return out;
}

function price(book:Book|undefined) {
  if (!book||!Array.isArray(book.asks)||!Array.isArray(book.bids)) return null;
  const valid=(x:Level)=>Number(x.price)>0&&Number(x.price)<1&&Number(x.size)>0&&Number.isFinite(Number(x.size));
  const asks=book.asks.filter(valid);
  const ask=Math.min(...asks.map(x=>Number(x.price)));
  const bid=Math.max(...book.bids.filter(valid).map(x=>Number(x.price)));
  if (!(bid>0&&ask<1)) return null;
  return {ask,bid,askSize:asks.filter(x=>Number(x.price)===ask).reduce((sum,x)=>sum+Number(x.size),0)};
}

const delta=(a:number|null,b:number|null,denom:number)=>finite(a)&&finite(b)?range((a-b)/denom,-1,1):null;
const directional=(a:number|null,b:number|null)=>number(a)+number(b)>0?(number(a)-number(b))/(number(a)+number(b)):null;
function rosterComparison(f:Fixture,provider:string|null,archive:HistoricMatch[],now:number) {
  const latest=archive?.find(r=>r.lineup?.length===5)?.lineup;
  const byId=new Map((f.players??[]).filter(p=>p.team_id===provider&&p.id).map(p=>[p.id,p.nickname]));
  if (!latest||byId.size!==5||!Number.isFinite(stamp(f.playersAt))||now-stamp(f.playersAt)>30_000||stamp(f.playersAt)>now) return null;
  const added=Array.from(byId).filter(([id])=>!latest.some(p=>p.id===id)).map(([,name])=>name);
  return {added,continuity:1-added.length/5};
}
const mapKey=(value:string)=>value.toLowerCase().replace(/^de_/,"").replace(/[^a-z0-9]/g,"");
const mapEdge=(map:MapHistory)=>map.games1>=3&&map.games2>=3
  ? (map.wins1+3)/(map.games1+6)-(map.wins2+3)/(map.games2+6) : null;

function activeMapHistory(f:Fixture) {
  const map=f.map;
  return (f.mapHistory??[]).find(entry=>map?mapKey(entry.map)===mapKey(map):entry.slot===1);
}

export function values(f:Fixture,now:number,live=currentMap(f,now)):SportingFeatures {
  const first=rosterComparison(f,f.providerTeam1,f.archive1,now);
  const second=rosterComparison(f,f.providerTeam2,f.archive2,now);
  const map=activeMapHistory(f);
  const playerAge=now-stamp(f.playersAt);
  const players=f.status==="live"&&playerAge>=0&&playerAge<=15_000?f.players??[]:[];
  const alive=(team:string|null)=>players.filter(p=>p.team_id===team&&p.alive).length;
  const complete=players.filter(p=>p.team_id===f.providerTeam1).length===5&&players.filter(p=>p.team_id===f.providerTeam2).length===5;
  return { prior:f.prior ?? NaN,recentForm:f.formSampleA>=3&&f.formSampleB>=3?f.formA/f.formSampleA-f.formB/f.formSampleB:null,
    mapForm:map?mapEdge(map):null,rosterContinuity:first&&second?first.continuity-second.continuity:null,
    rank:f.mlContext?.rankKnown?delta(f.mlContext.rank2,f.mlContext.rank1,4):null,
    seriesScore:delta(f.series1,f.series2,3),roundScore:delta(f.round1,f.round2,13),
    playersAlive:complete?delta(alive(f.providerTeam1),alive(f.providerTeam2),5):null,
    equipment:live?live.equipmentEdge/.055:null,advantageUpsets:null,moneyShare:directional(f.flow1,f.flow2),
    eliteFlow:directional(f.elite1,f.elite2),similarFlow:directional(f.similar1,f.similar2),sideSwitches:null };
}

function currentMap(f:Fixture,now:number) {
  if (f.status!=="live"||!f.map||!finite(f.round1)||!finite(f.round2)||!finite(f.round)) return null;
  const playerAge=now-stamp(f.playersAt);
  const events=f.roundEvents??[];
  const bombEnded=events.some(e=>e.round_number===f.round&&(e.kind==="defuse"||e.extra==="Bomba explodiu"));
  const players=playerAge>=0&&playerAge<=15_000?(f.players??[]).map(player=>({
    ...player,team:player.team_id&&player.team_id===f.providerTeam1?f.team1:player.team_id&&player.team_id===f.providerTeam2?f.team2:undefined
  })):[];
  const live=sevenxLiveMap({a:f.round1,b:f.round2,round:f.round,teams:[f.team1,f.team2],
    players,events,bomb:f.bomb===true&&!bombEnded});
  const history=activeMapHistory(f);
  const edge=history?mapEdge(history):null;
  if(!live||edge===null||live.chance<=0||live.chance>=1)return live;
  // The historical map edge fades as current rounds provide more direct evidence.
  const weight=Math.max(0,1-(f.round1+f.round2)/24);
  const logOdds=Math.log(live.chance/(1-live.chance))+edge*weight;
  return {...live,chance:1/(1+Math.exp(-logOdds))};
}

function forecast(f:Fixture,mode:SevenXMode,features:SportingFeatures, now:number,live=currentMap(f,now)) {
  const baseAt=stamp(f.priorAt),currentAt=stamp(f.liveAt);
  if (!(features.prior>0&&features.prior<1)||!Number.isFinite(baseAt)) return null;
  const isLive=f.status==="live";
  if (isLive && (!live||!hasLiveAnalysis(live)||!(currentAt<=now&&now-currentAt<=30_000))) return null;
  let p=features.prior;
  const trained=f.trained[mode];
  const lgbmPred=f.lgbm?.[mode];
  let version=f.priorVersion??"elo-pré-jogo";
  let learned=false;
  const lgbmMaxAge=mode==="live"?120_000:15*60_000;
  if (lgbmPred && finite(lgbmPred.team1Prob) && lgbmPred.team1Prob>0 && lgbmPred.team1Prob<1 &&
      now-stamp(lgbmPred.predictedAt)<=lgbmMaxAge) {
    p=lgbmPred.team1Prob;
    version=lgbmPred.modelVersion+" · LightGBM";
    learned=true;
  } else if (trained?.model) {
    try { p=predictSevenXChallenger(trained.model,mode,features); version=trained.featureVersion+" · ML"; learned=true; }
    catch { /* Use the active statistical model when the learned profile cannot predict. */ }
  }
  if (isLive&&!learned) {
    const prior=range(features.prior,.07,.93);
    const bestOf=Number(f.format?.toUpperCase().replace(/^BO/,""));
    if (live&&(bestOf===1||bestOf===3||bestOf===5)&&finite(f.series1)&&finite(f.series2)&&
        Math.max(f.series1,f.series2)<(bestOf+1)/2) {
      let low=0, high=1;
      for(let step=0;step<16;step++){
        const mid=(low+high)/2;
        if(seriesFromMaps(0,0,bestOf,mid)<prior)low=mid;
        else high=mid;
      }
      const future=(low+high)/2;
      p=live.chance*seriesFromMaps(f.series1+1,f.series2,bestOf,future)
        +(1-live.chance)*seriesFromMaps(f.series1,f.series2+1,bestOf,future);
      version="7x ao vivo · mapa Cito e força pré-jogo";
    } else {
      const advantage=range(number(features.roundScore)*2.3+number(features.seriesScore)*2.4,-2.6,2.6);
      p=1/(1+Math.exp(-(Math.log(prior/(1-prior))+advantage)));
      version+=" · placar Cito";
    }
  }
  const pick1=p>=.5;
  return {version,probability:pick1?p:1-p,teamId:pick1?f.team1:f.team2,observedAt:isLive?currentAt:baseAt,
    pregameMaxAgeMs:f.mlContext?12*3600_000:undefined,live};
}

function hasLiveAnalysis(live:ReturnType<typeof currentMap>) {
  return !!live&&(live.observingRound||live.performance);
}

function predictionFor(f:Fixture,contract:Contract,now:number) {
  const isLive=f.status==="live";
  const version="7x · projeção por mapas";
  const bestOf=Number(f.format?.toUpperCase().replace(/^BO/,""));
  const observedAt=stamp(isLive?f.liveAt:f.priorAt);
  if(!finite(f.prior)||f.prior<=0||f.prior>=1||![1,3,5].includes(bestOf)||!Number.isFinite(observedAt)||
    observedAt>now||now-observedAt>(isLive?30_000:(f.mlContext?12:3)*3600_000))return null;
  const current=isLive?currentMap(f,now):null;
  if(isLive&&(!hasLiveAnalysis(current)||!finite(f.series1)||!finite(f.series2)||f.mapSlot!==f.series1+f.series2+1))return null;
  let map1=modelMapPrior(f.prior,bestOf);
  if(!isLive&&contract.kind==="map"){
    const history=(f.mapHistory??[]).find(map=>map.slot===contract.slot);
    const edge=history?mapEdge(history):null;
    if(edge===null)return null;
    if(map1>0&&map1<1)map1=1/(1+Math.exp(-(Math.log(map1/(1-map1))+edge)));
  }
  const chance=contractProbability(contract,{bestOf,score1:isLive?f.series1!:0,score2:isLive?f.series2!:0,
    map1,currentMap1:current?.chance});
  return chance!==null&&chance>0&&chance<1?{chance,observedAt,version,current,pregameMaxAgeMs:f.mlContext?12*3600_000:undefined}:null;
}

async function connections() {
  const directory=process.env.CREDENTIALS_DIRECTORY;
  if (!directory) throw new Error("Credenciais do motor indisponíveis");
  const [jwtKey,bankKey]=await Promise.all(["jwt","bank-key"].map(name=>readFile(join(directory,name),"utf8").then(t=>t.trim())));
  async function request(path:string,payload:unknown,bank=false) {
    const claims=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+60}];
    const header=claims.map(value=>Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
    const jwt=`${header}.${createHmac("sha256",jwtKey!).update(header).digest("base64url")}`;
    const response=await fetch(`http://127.0.0.1:${bank?17656:17300}/${path}`,{method:"POST",headers:{
      Authorization:`Bearer ${bank?bankKey:jwt}`,"Content-Type":"application/json",Prefer:bank?"return=representation":"resolution=ignore-duplicates,return=minimal",
    },body:JSON.stringify(payload),signal:AbortSignal.timeout(9000)});
    if (!response.ok) throw new Error(`Interface ${path}: HTTP ${response.status}`);
    return response.status===204||response.status===201&&!bank?null:await response.json();
  }
  return request;
}

async function books(tokens:string[]) {
  if (!tokens.length) return new Map<string,Book>();
  const res=await fetch("https://clob.polymarket.com/books",{method:"POST",headers:{"Content-Type":"application/json"},
    signal:AbortSignal.timeout(6000),body:JSON.stringify(tokens.map(token_id=>({token_id})))});
  if (!res.ok) return new Map<string,Book>();
  const result=await res.json();
  return new Map<string,Book>(Array.isArray(result)?result.map((b:Book)=>[b.asset_id,b]):[]);
}


const RECENT_ASKS = new Map<string, { ask: number; at: number }>();

function seriesPaths(bestOf: number): string[] {
  const need = Math.floor((Math.max(bestOf || 3, 1) + 1) / 2);
  const out: string[] = [];
  const walk = (p: string, a: number, b: number) => {
    if (a === need || b === need) { out.push(p); return; }
    walk(p + "a", a + 1, b);
    walk(p + "b", a, b + 1);
  };
  walk("", 0, 0);
  return out;
}

function compatiblePaths(contract: Contract, slot: 1 | 2, bestOf: number): string[] {
  const all = seriesPaths(bestOf);
  const me = slot === 1 ? "a" : "b";
  if (contract.kind === "series") return all.filter(p => p.endsWith(me));
  if (contract.kind === "map") return all.filter(p => p.length >= contract.slot && p[contract.slot - 1] === me);
  if (contract.kind === "handicap") {
    const line = Math.abs(contract.line);
    const isMinus = slot === 1 ? contract.line < 0 : contract.line > 0;
    return all.filter(p => {
      const mine = [...p].filter(c => c === me).length;
      const margin = 2 * mine - p.length;
      return margin > (isMinus ? line : -line);
    });
  }
  if (contract.kind === "totals") {
    return all.filter(p => (slot === 1 ? p.length > contract.line : p.length < contract.line));
  }
  return all;
}

function isCoherentWithOpen(existing: readonly Position[], candidate: Contract, slot: 1 | 2, bestOf: number): boolean {
  let allowed = compatiblePaths(candidate, slot, bestOf);
  for (const pos of existing) {
    const c = pos.contract ?? { kind: "series" as const };
    const s = pos.teamSlot === 2 ? 2 : 1;
    const set = new Set(compatiblePaths(c, s, bestOf));
    allowed = allowed.filter(p => set.has(p));
    if (!allowed.length) return false;
  }
  return allowed.length > 0;
}

function isHighTierForFix(tier: string | null | undefined): boolean {
  const t = String(tier ?? "").trim().toLowerCase();
  return ["s", "1", "a", "tier_s", "tier_1", "s-tier", "tier s", "tier 1"].includes(t);
}

function detectLiveThrow(f: Fixture, teamName: string, live: ReturnType<typeof currentMap> = null): string | null {
  const events = (f.roundEvents ?? []).filter(e => e.kind === "round").slice(-6);
  if (events.length >= 4) {
    let lostStreak = 0;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]?.actor && events[i]!.actor !== teamName) lostStreak++;
      else break;
    }
    if (lostStreak >= 5) return `Sequencia de ${lostStreak} rounds perdidos seguidos por ${teamName} (risco de colapso/throw).`;
    const isTeam1 = teamName === f.team1Name;
    const eqAdvantage = live?.equipmentEdge ? (isTeam1 ? live.equipmentEdge : -live.equipmentEdge) : 0;
    const myAlive = live?.alive ? (isTeam1 ? live.alive[0] : live.alive[1]) : null;
    const oppAlive = live?.alive ? (isTeam1 ? live.alive[1] : live.alive[0]) : null;
    if (lostStreak >= 3 && eqAdvantage > 0.03 && myAlive !== null && oppAlive !== null && oppAlive - myAlive >= 3) {
      return `Colapso em vantagem de equipamento (${myAlive}x${oppAlive} vivos apos ${lostStreak} rounds perdidos por ${teamName}).`;
    }
  }
  return null;
}

function checkAntiDelay(conditionId: string, ask: number, now: number): string | null {
  const prev = RECENT_ASKS.get(conditionId);
  RECENT_ASKS.set(conditionId, { ask, at: now });
  if (prev && now - prev.at <= 10_000 && Math.abs(ask - prev.ask) >= 0.08) {
    return `Salto brusco de preco (${Math.round(prev.ask * 100)}c -> ${Math.round(ask * 100)}c em ${Math.round((now - prev.at) / 1000)}s): bloqueado contra delay de telemetria.`;
  }
  return null;
}

function matchFacts(f:Fixture,now:number) {
  const at=f.status==="live"?stamp(f.liveAt):stamp(f.citoSeenAt);
  if(!Number.isFinite(at)||at>now)return [];
  const description=[f.event,f.stage,f.tier?`Tier ${f.tier}`:null,f.format].filter(Boolean).join(" · ");
  return description?[{source:"cito" as const,pillar:"context",observedAt:at,description:`Contexto do evento: ${description}.`}]:[];
}

function liveFacts(f:Fixture,live:NonNullable<ReturnType<typeof currentMap>>):SevenXEvidence[] {
  const observedAt=stamp(f.liveAt),playerAt=stamp(f.playersAt);
  const lines:SevenXEvidence[]=[{source:"cito",pillar:"live_score",observedAt,description:
    `${f.map??"Mapa atual"} · ${f.round1}–${f.round2}, round ${f.round}. Chance do mapa para ${f.team1Name}: ${(live.chance*100).toFixed(1)}%.`}];
  if(live.currentSide) lines.push({source:"cito",pillar:"side",observedAt:playerAt,description:
    `${f.team1Name} está de ${live.currentSide}${live.nextSide?` e troca para ${live.nextSide} em até ${live.remainingOnSide} rounds`:""}.`+
    (live.nextSideEdge?` A troca ${live.nextSideEdge>0?"favorece":"desfavorece"} esse time pelo histórico de rounds deste mapa.`:"")});
  if(live.alive&&live.hp) lines.push({source:"cito",pillar:"economy",observedAt:playerAt,description:
    `Round atual: ${live.alive.join(" × ")} jogadores vivos e ${live.hp.join(" × ")} HP observado.`+
    (live.equipmentEdge?` As armas dos jogadores vivos favorecem ${live.equipmentEdge>0?f.team1Name:f.team2Name}.`:"")+
    (live.bombUsed?" A bomba plantada entrou no cálculo.":"")});
  if(live.performance) lines.push({source:"cito",pillar:"momentum",observedAt:playerAt,description:
    live.momentum?`O saldo de abates e mortes neste mapa favorece ${live.momentum>0?f.team1Name:f.team2Name}.`:
      "O saldo de abates e mortes está equilibrado entre os dois times."});
  return lines;
}

function facts(f:Fixture,mode:SevenXMode,now:number) {
  const evidence:SevenXEvidence[]=[];
  const baseAt=stamp(f.priorAt);
  if(finite(f.prior)&&baseAt<=now) evidence.push({source:"model",pillar:"model",observedAt:baseAt,description:
    `Base pré-jogo para ${f.team1Name}: ${(f.prior*100).toFixed(1)}% (${f.mlContext?"regressão logística calibrada":f.priorVersion??"Elo"}).`+
    (finite(f.eloReference)?` Referência Elo no mesmo jogo: ${(f.eloReference*100).toFixed(1)}%.`:"")});
  const rest=f.mlContext;
  if(rest&&baseAt<=now&&finite(rest.rest1)&&finite(rest.rest2)) evidence.push({source:"model",pillar:"context",observedAt:baseAt,description:
    `Dados do pré-jogo: forma e nível dos adversários, descanso de ${rest.rest1.toFixed(1)} × ${rest.rest2.toFixed(1)} dias e ${rest.rankKnown?"ranking Valve da época":"ranking incompleto"}.`});
  const map=activeMapHistory(f);
  if(map&&(map.games1||map.games2)) evidence.push({source:"cito",pillar:"map",observedAt:now,description:
    `${map.map}${map.slot?` (mapa ${map.slot})`:""} · histórico Cito: ${map.wins1}/${map.games1} × ${map.wins2}/${map.games2} vitórias.`+
    (mapEdge(map)===null?" Amostra abaixo de três mapas para pelo menos um dos times.":" O histórico recebe menos peso à medida que avançam os rounds.")});
  if(f.formSampleA>=3&&f.formSampleB>=3)evidence.push({source:"cito",pillar:"form",observedAt:now,description:
    `Forma em séries da Cito · ${f.team1Name} venceu ${f.formA} de ${f.formSampleA} · ${f.team2Name} venceu ${f.formB} de ${f.formSampleB}.`});
  for (const [name, archive, provider] of [[f.team1Name,f.archive1,f.providerTeam1],[f.team2Name,f.archive2,f.providerTeam2]] as const) {
    if (archive?.length) evidence.push({source:"cito",pillar:"form",observedAt:now,description:
      `${name}: ${archive.filter(r=>r.won).length} vitória(s) em ${archive.length} série(s) da memória Cito. Último adversário: ${archive[0]?.opponent??"indisponível"}.`});
    const lineup=rosterComparison(f,provider,archive,now);
    if(lineup?.added.length) evidence.push({source:"cito",pillar:"roster",observedAt:stamp(f.playersAt),description:
      `${name}: ${lineup.added.join(", ")} na escalação atual, comparada ao último quinteto completo registrado pela Cito.`});
  }
  if (mode==="fix"&&Number.isFinite(stamp(f.fixAt))) {
    evidence.push({source:"fix",pillar:"fix_index",observedAt:stamp(f.fixAt),description:`Índice Fix ${f.fixScore} pts · ${f.fixLevel==="alta"?"Suspeita alta":f.fixLevel==="suspeita"?"Suspeita":f.fixLevel==="atencao"?"Atenção":"Normal"}.`});
    if (Array.isArray(f.fixReasons)) for (const q of f.fixReasons.slice(0,6)) {
      const text=typeof q==="string"?q:typeof q?.text==="string"?q.text:"";
      if (text) evidence.push({source:"fix",pillar:"fix_wallets",observedAt:stamp(f.fixAt),description:text.slice(0,220)});
    }
    if (finite(f.flow1)||finite(f.flow2)) evidence.push({source:"polymarket",pillar:"fix_flow",observedAt:now,description:
      `Compras observadas em 6 h: US$ ${number(f.flow1).toFixed(2)} × US$ ${number(f.flow2).toFixed(2)}. Elite: US$ ${number(f.elite1).toFixed(2)} × US$ ${number(f.elite2).toFixed(2)}.`});
    if (finite(f.similar1)||finite(f.similar2)) evidence.push({source:"polymarket",observedAt:now,description:
      `Compras de carteiras similares à elite: US$ ${number(f.similar1).toFixed(2)} × US$ ${number(f.similar2).toFixed(2)}.`});
    for(const event of f.fixWallets??[]){
      const observedAt=stamp(event.at);
      if(!Number.isFinite(observedAt)||observedAt>now)continue;
      const wallet=event.wallet.slice(0,6)+"…"+event.wallet.slice(-4);
      const time=new Date(observedAt).toLocaleTimeString("pt-BR",{timeZone:"America/Sao_Paulo"});
      evidence.push({source:"polymarket",observedAt,description:
        `${time} BRT · ${wallet} · ${event.kind.replaceAll("_"," ")} · ${event.team??event.market??"mercado"} · US$ ${event.usd.toFixed(2)}`+
        (event.reasons?.length?` · ${event.reasons.join(", ")}`:"")});
    }
  }
  return [...evidence,...matchFacts(f,now)];
}

function array(input:string|string[]) { return Array.isArray(input)?input:JSON.parse(input) as string[]; }

export async function runSevenXSignals(ids:string[]|null=null) {
  const request=await connections();
  const [positions,exposure]=await Promise.all([
    request("internal/bank/open",{},true) as Promise<Position[]>,
    request("internal/bank/exposure",{},true) as Promise<string[]>,
  ]);
  const already=new Set(exposure);
  if (blocked.size>2048) blocked.clear();
  if (evaluated.size>1024) evaluated.clear();
  const initial=Date.now();
  const input=await request("rpc/sevenx_bot_signal_input",{p_ids:ids}) as Fixture[];
  const fixtures=input.filter(f=>!already.has(f.id)&&!blocked.has(f.id)&&
    conditionPattern.test(f.condition)&&tokenPattern.test(f.token1)&&tokenPattern.test(f.token2)&&
    initial-(evaluated.get(f.id)??0)>=(ids?1000:20_000));
  for (const f of fixtures) evaluated.set(f.id,initial);
  const held=input.filter(f=>positions.some(p=>p.matchId===f.id));
  const secondary=new Map<string,Market[]>();
  const discovery=fixtures.filter(f=>finite(f.prior)&&f.prior>0&&f.prior<1).slice(0,12);
  await Promise.all(discovery.map(async f=>secondary.set(f.id,await secondaryMarkets(f).catch(()=>[]))));
  const tokens=Array.from(new Set([...fixtures,...held].flatMap(f=>[f.token1,f.token2]).concat(
    positions.flatMap(p=>p.tokenId?[p.tokenId]:[]),
    [...secondary.values()].flatMap(set=>set.flatMap(m=>m.tokens))
  ).filter(token=>tokenPattern.test(token))));
  const quoteBooks=await books(tokens).catch(()=>new Map<string,Book>());
  const pricedAt=Date.now();
  const rows=[];
  let entries=0;
  for (const f of fixtures) {
    const modes:SevenXMode[]=f.status==="live"?["live","fix"]:["pre_match","fix"];
    type Signal=Extract<ReturnType<typeof assessSevenXSignal>,{status:"sinal_simulado"}>;
    const candidates:{signal:Signal;market:Market;slot:1|2}[]=[];
    const askFor=(token:string,condition=f.condition)=> {
      const matched=quoteBooks.get(token);
      return price(matched?.market?.toLowerCase()===condition?matched:undefined);
    };
    const series:Market={contract:{kind:"series"},condition:f.condition,tokens:[f.token1,f.token2],
      picks:[f.team1Name,f.team2Name],label:"Vencedor da série"};
    const book1=askFor(f.token1),book2=askFor(f.token2);
    const fair=book1&&book2?marketFair1(book1,book2):null;
    for (const mode of modes) {
      const now=Date.now();
      const live=currentMap(f,now);
      const feat=values(f,now,live);
      const prediction=forecast(f,mode,feat,now,live);
      const first=prediction?.teamId===f.team1;
      const observed=first?book1:book2;
      const evidence=[...(live?liveFacts(f,live):[]),...facts(f,mode,now)];
      if(f.status==="live"&&!hasLiveAnalysis(live))evidence.unshift({
        source:"model",observedAt:now,description:"Sem telemetria recente de jogadores suficiente para uma entrada ao vivo."});
      const fixTeamId=f.fixSide==="A"?f.team1:f.fixSide==="B"?f.team2:null;
      const opposingFlags:string[]=[];
      if (mode==="fix" && isHighTierForFix(f.tier)) {
        opposingFlags.push("fix_bloqueado_tier_alto");
        evidence.push({source:"fix",pillar:"tier_guard",observedAt:now,description:`Fix bloqueado em Tier ${f.tier}: entradas de Fix sao restritas a tiers inferiores (Tier 2/3/4).`});
      }
      if (mode!=="fix" && !isHighTierForFix(f.tier) && fixTeamId && prediction && (f.fixLevel==="alta" || (f.fixLevel==="suspeita" && number(f.fixScore)>=50)) && fixTeamId!==prediction.teamId) {
        opposingFlags.push("fix_contra");
        evidence.push({source:"fix",pillar:"fix_contra",observedAt:stamp(f.fixAt)||now,description:`Alerta Fix contrario (${f.fixLevel}, ${f.fixScore} pts) no adversario.`});
      }
      if (mode==="live" && prediction) {
        const pickedName = prediction.teamId===f.team1 ? f.team1Name : f.team2Name;
        const throwWarn = detectLiveThrow(f, pickedName, live);
        if (throwWarn) {
          opposingFlags.push("throw_detectado");
          evidence.push({source:"cito",pillar:"throw_guard",observedAt:now,description:throwWarn});
        }
        if (observed) {
          const delayWarn = checkAntiDelay(f.condition, observed.ask, now);
          if (delayWarn) {
            opposingFlags.push("salto_preco_delay");
            evidence.push({source:"polymarket",pillar:"delay_guard",observedAt:pricedAt,description:delayWarn});
          }
        }
      }
      const decision=assessSevenXSignal({mode,matchStatus:f.status,kickoff:stamp(f.scheduledAt),now,
        strictConfluence:true,minIndependentEvidence:3,opposingFlags,
        forecast:prediction,evidence,fix:f.fixLevel&&fixTeamId?{level:f.fixLevel,teamId:fixTeamId,observedAt:stamp(f.fixAt)}:null,
        quote:observed&&prediction&&f.quoteOpen!==false?{...observed,source:"polymarket",conditionId:f.condition,teamId:prediction.teamId,observedAt:pricedAt}:null});
      const fairPicked=fair===null?null:first?fair:1-fair;
      const gap=decision.status==="sinal_simulado" && (fairPicked===null || Math.abs(decision.probability-fairPicked)>MAX_DIVERGENCE);
      if (gap) evidence.push({source:"polymarket",observedAt:pricedAt,description:fairPicked===null?
        "Livro insuficiente nos dois lados para conferir a probabilidade do mercado.":
        `Probabilidade do mercado ${(fairPicked*100).toFixed(1)}%; a divergência excede o limite do filtro de valor do 7x.`});
      if("edge" in decision) evidence.push({source:"polymarket",observedAt:pricedAt,description:
        `Odd de compra ${decision.decimalOdds.toFixed(2)} · custo com taxa ${(100*decision.cost).toFixed(1)}¢ · liquidez US$ ${decision.liquidityUsd.toFixed(2)} · EV ${(100*decision.edge).toFixed(1)}%.`});
      const comparison=mode==="pre_match"&&f.mlContext&&finite(f.prior)&&finite(f.eloReference)?{
        ml:f.prior,elo:f.eloReference,
        replay:[f.prior,f.eloReference].map(chance=>{
          const pickFirst=chance>=.5,book=pickFirst?book1:book2,teamId=pickFirst?f.team1:f.team2;
          const probability=pickFirst?chance:1-chance;
          const marketChance=fair===null?null:pickFirst?fair:1-fair;
          const result=assessSevenXSignal({mode,now,kickoff:stamp(f.scheduledAt),matchStatus:f.status,evidence,fix:null,
            forecast:{version:"comparação",teamId,probability,observedAt:stamp(f.priorAt),pregameMaxAgeMs:12*3600_000},
            quote:book&&f.quoteOpen!==false?{...book,teamId,source:"polymarket",conditionId:f.condition,observedAt:pricedAt}:null});
          return {teamId,cost:"cost" in result?result.cost:null,
            eligible:result.status==="sinal_simulado"&&marketChance!==null&&Math.abs(probability-marketChance)<=MAX_DIVERGENCE};
        })
      }:null;
      const category=f.status==="live"&&!hasLiveAnalysis(live)?"telemetria_indisponivel":
        gap?"divergencia_mercado":decision.status;
      rows.push({match_id:f.id,mode,bucket:Math.floor(now/60_000),team1_id:f.team1,team2_id:f.team2,category,
        details:{evidence,phase:f.status,model:prediction?.version??null,comparison,
          prediction:prediction?{teamId:prediction.teamId,probability:prediction.probability}:null,
          pricing:"edge" in decision?{edge:decision.edge,ask:decision.ask,cost:decision.cost,liquidityUsd:decision.liquidityUsd}:null,
          memory:[f.memory1,f.memory2],event:f.event,stage:f.stage,tier:f.tier}});
      if (decision.status==="sinal_simulado"&&!gap) candidates.push({signal:decision,market:series,slot:first?1:2});
    }
    for(const market of secondary.get(f.id)??[]){
      const now=Date.now(), reading=predictionFor(f,market.contract,now);
      if(!reading)continue;
      const first=askFor(market.tokens[0],market.condition), second=askFor(market.tokens[1],market.condition);
      const fair=first&&second?marketFair1(first,second):null;
      if(fair===null||Math.abs(reading.chance-fair)>MAX_DIVERGENCE)continue;
      const slot=reading.chance>=.5?1:2;
      const q=slot===1?first:second;
      const mode=f.status==="live"?"live":"pre_match";
      const selection=market.picks[slot-1]!;
      const evidence=[...(reading.current?liveFacts(f,reading.current):[]),...facts(f,mode,now)];
      const mapSlot=market.contract.kind==="map"?market.contract.slot:null;
      const history=mapSlot===null?null:f.mapHistory?.find(map=>map.slot===mapSlot);
      if(history&&!reading.current)evidence.unshift({source:"cito",observedAt:now,description:
        `Mapa ${history.slot} · ${history.map}: ${f.team1Name} ${history.wins1}/${history.games1} vitórias × ${f.team2Name} ${history.wins2}/${history.games2}.`});
      evidence.push({source:"model",observedAt:reading.observedAt,description:market.contract.kind==="map"?
        `${market.label} · chance se o mapa for disputado; placar da série e telemetria Cito quando disponíveis.`:
        `${market.label} · chance calculada a partir dos placares possíveis da série.`});
      const openForMatch = positions.filter(pos => pos.matchId === f.id);
      const bestOfSec = Number(f.format?.toUpperCase().replace(/^BO/, "")) || 3;
      const secFlags:string[] = [];
      if (openForMatch.length && !isCoherentWithOpen(openForMatch, market.contract, slot as 1|2, bestOfSec)) {
        secFlags.push("serie_incoerente");
      }
      if (mode==="live" && q) {
        const delayWarn = checkAntiDelay(market.condition, q.ask, now);
        if (delayWarn) secFlags.push("salto_preco_delay");
      }
      const decision=assessSevenXSignal({mode,matchStatus:f.status,kickoff:stamp(f.scheduledAt),now,fix:null,evidence,
        strictConfluence:true,minIndependentEvidence:3,opposingFlags:secFlags,
        forecast:{version:reading.version,probability:slot===1?reading.chance:1-reading.chance,teamId:selection,
          observedAt:reading.observedAt,pregameMaxAgeMs:reading.pregameMaxAgeMs},
        quote:q?{...q,source:"polymarket",conditionId:market.condition,teamId:selection,observedAt:pricedAt}:null});
      if(decision.status==="sinal_simulado")candidates.push({signal:decision,market,slot});
    }
    candidates.sort((a,b)=>b.signal.edge-a.signal.edge);
    const best=candidates[0];
    if (!best) continue;
    const {signal:primary,market:selected,slot}=best;
    const [linked,actual]=await Promise.all([gamma(f.condition).catch(()=>null),gamma(selected.condition,true).catch(()=>null)]);
    const slug=linked?.events?.[0]?.slug??"";
    if(!actual||actual.closed||actual.acceptingOrders===false||!linked||linked.closed||actual.events?.[0]?.slug!==slug||
      !/^[a-z0-9-]{1,180}$/i.test(slug)||Date.now()-pricedAt>20_000)continue;
    let currentTokens:string[];
    try {currentTokens=array(actual.clobTokenIds);}catch{continue;}
    if(currentTokens.length!==2||!selected.tokens.every(token=>currentTokens.includes(token)))continue;
    const group=candidates.map(c=>c.signal).filter(c=>c.conditionId===primary.conditionId&&c.teamId===primary.teamId);
    const reasons=group.flatMap(c=>c.evidence).sort((a,b)=>Number(a.description.startsWith("Contexto do evento"))-
      Number(b.description.startsWith("Contexto do evento")));
    const uniquePillars=new Set(reasons.map(e=>e.pillar??e.source));
    const evidence=[`Entrada simulada · ${selected.label} → ${selected.picks[slot-1]}.`,
      `Modos concordantes: ${group.map(c=>modeLabels[c.mode]).join(" · ")} · Confluencia: ${uniquePillars.size} evidencias independentes. Modelo: ${primary.modelVersion}.`,
      `Probabilidade ${(100*primary.probability).toFixed(1)}% · compra ${(100*primary.ask).toFixed(1)}¢ · custo com taxa ${(100*primary.cost).toFixed(1)}¢ · EV +${(100*primary.edge).toFixed(1)}% · liquidez US$ ${primary.liquidityUsd.toFixed(0)}.`,
      `Checagens: sem Fix contrario · sem sinal de throw · serie coerente.`,
      ...Array.from(new Set(reasons.map(e=>e.description))).slice(0,12)];
    const positionId=idOf({...f,condition:selected.condition});
    const entry:Entry={id:positionId,mode:primary.mode,fixture:`${f.team1Name} × ${f.team2Name}`.slice(0,160),market:selected.label.slice(0,80),
      pick:selected.picks[slot-1]!.slice(0,120),odds:primary.decimalOdds,link:`https://polymarket.com/event/${slug}`,
      evidence:evidence.map(line=>line.slice(0,240)),recordedAt:primary.observedAt,quoteAt:primary.quoteAt,
      entryPhase:f.status==="live"?"live":"pre_match",matchId:f.id,conditionId:selected.condition,teamSlot:slot,
      contract:selected.contract,tokenId:selected.tokens[slot-1]!};
    const result=await request("internal/bank/entry",entry,true);
    if (result?.status==="recorded") {
      entries++;
      rows.push({match_id:f.id,mode:primary.mode,bucket:primary.observedAt,team1_id:f.team1,team2_id:f.team2,
        category:"entrada_simulada",details:{evidence:evidence.map(description=>({description})),phase:f.status,model:primary.modelVersion,
          contract:selected.contract,market:selected.label,odds:primary.decimalOdds,
          memory:[f.memory1,f.memory2],event:f.event,stage:f.stage,tier:f.tier}});
    }
    if (result?.status==="recorded"||result?.status==="duplicate"||result?.status==="fixture_exposed") blocked.add(f.id);
  }
  let sales=0;
  const samples:{condition:string;at:number;odd1:number|null;odd2:number|null}[]=[];
  for(const markets of secondary.values())for(const m of markets){
    const q=m.tokens.map(token=>{
      const book=quoteBooks.get(token);
      return book?.market?.toLowerCase()===m.condition?price(book):null;
    });
    if(q.some(Boolean))samples.push({condition:m.condition,at:pricedAt,odd1:q[0]?1/q[0].ask:null,odd2:q[1]?1/q[1].ask:null});
  }
  for (const f of held) {
    for(const p of positions.filter(item=>item.matchId===f.id)){
      const now=Date.now();
      if(now-pricedAt>20_000||pricedAt-p.openedAt<30_000||!p.tokenId&&p.conditionId!==f.condition)continue;
      const contract=p.contract??{kind:"series"};
      const token=p.tokenId??(p.teamSlot===1?f.token1:f.token2);
      const confirmed=quoteBooks.get(token);
      const best=confirmed?.market?.toLowerCase()===p.conditionId?price(confirmed):null;
      if(!best||best.bid>best.ask||best.ask-best.bid>.08)continue;
      samples.push({condition:p.conditionId,at:pricedAt,odd1:p.teamSlot===1?1/best.ask:null,odd2:p.teamSlot===2?1/best.ask:null});
      const mode=f.status==="live"?"live":"pre_match";
      const reading=contract.kind==="series"?forecast(f,mode,values(f),now):null;
      const chanceMap=contract.kind==="series"?null:predictionFor(f,contract,now);
      const first=reading?(reading.teamId===f.team1?reading.probability:1-reading.probability):chanceMap?.chance;
      if(first===undefined||first===null)continue;
      const probability=p.teamSlot===1?first:1-first;
      const depth=confirmed!.bids.filter(row=>Number(row.price)===best.bid&&Number(row.size)>0).reduce((sum,row)=>sum+Number(row.size),0);
      // Vende por morte certa pelo placar OU por invalidacao real (Fix alta contrario em Tier 2-4 / throw confirmado).
      const bestOf=Number(f.format?.toUpperCase().replace(/^BO/,""));
      const deadScore=f.status==="live"&&deathByScore({contract,bestOf,slot:p.teamSlot,series1:f.series1??NaN,series2:f.series2??NaN,round1:f.round1??NaN,round2:f.round2??NaN});
      const fixInvalid=!isHighTierForFix(f.tier)&&f.fixLevel==="alta"&&((f.fixSide==="A"&&p.teamSlot===2)||(f.fixSide==="B"&&p.teamSlot===1));
      const throwInvalid=f.status==="live"?detectLiveThrow(f,p.teamSlot===1?f.team1Name:f.team2Name,currentMap(f,now)):null;
      if(!deadScore&&!fixInvalid&&!throwInvalid)continue;
      const exit=exitValue({odds:p.odds,bid:best.bid,depth,probability:fixInvalid||throwInvalid?Math.min(probability,0.25):probability,stakeCents:2000});
      if(!exit||1/best.bid>1000)continue;
      const current=await gamma(p.conditionId,true).catch(()=>null);
      if(!current||current.closed||current.acceptingOrders===false||Date.now()-pricedAt>20_000)continue;
      const exitReason=deadScore
        ?"Morte certa pelo placar (rival em match point com 7+ rounds de vantagem no mapa decisivo): venda para salvar parte da banca."
        :fixInvalid
        ?`Invalidacao por Fix contrario (${f.fixScore} pts, suspeita alta no adversario): saida antecipada de protecao.`
        :`Invalidacao ao vivo (${throwInvalid}): saida antecipada de protecao.`;
      const evidence=[
        `${p.market} → ${p.pick}. ${exitReason}`,
        `Venda líquida US$ ${(exit.proceeds/100).toFixed(2)}; manter tinha valor estimado de US$ ${(exit.hold/100).toFixed(2)} após reavaliar a chance em ${(probability*100).toFixed(1)}%.`,
        `Polymarket: compra a ${(best.bid*100).toFixed(1)}¢ com liquidez para toda a posição. ${f.status==="live"?`CitoAPI: ${f.map??"mapa atual"}, ${f.round1}–${f.round2}, round ${f.round}.`:"Antes do início da partida."}`];
      const sell:Closure={id:p.id,kind:"sell",recordedAt:Date.now(),exitOdds:1/best.bid,netReturnCents:exit.proceeds,evidence};
      const closed=await request("internal/bank/close",sell,true);
      if(closed?.status==="recorded"){
        sales++;blocked.add(f.id);
        rows.push({match_id:f.id,mode,bucket:sell.recordedAt,team1_id:f.team1,team2_id:f.team2,category:"venda_simulada",
          details:{phase:f.status,contract,market:p.market,entryOdds:p.odds,exitOdds:sell.exitOdds,holdProbability:probability,
            proceeds:exit.proceeds,expectedHold:exit.hold,profit:exit.gain,evidence:evidence.map(description=>({description}))}});
      }
    }
  }
  if(samples.length)await request("rpc/sevenx_bot_record_book_samples",{p_samples:samples.slice(0,200)}).catch(()=>null);
  if (rows.length) {
    const distinct=new Map(rows.map(row=>[`${row.match_id}:${row.mode}:${row.bucket}`,row]));
    await request("sevenx_bot_decisions",Array.from(distinct.values()));
  }
  if (!ids) {
    const sold=await request("internal/bank/sales",{},true) as Position[];
    if(positions.length||sold.length)await settle(request,positions.concat(sold));
  }
  if (!ids||entries||sales) {
    const snapshot=await request("internal/bank/snapshot",{},true);
    await request("rpc/sevenx_bot_save_dashboard",{p_entries:snapshot});
  }
  return {fixtures:fixtures.length,seen:input.length,decisions:rows.length,entries,sales};
}

async function settle(request:Awaited<ReturnType<typeof connections>>,positions:Position[]) {
  async function complete(p:Position,result:Closure,official:ClosedFixture){
    if(p.soldCents===null){await request("internal/bank/close",result,true);return;}
    const saved=await request("internal/bank/review-sale",result,true);
    if(!saved?.reviewed)return;
    const gain=p.soldCents-result.netReturnCents;
    await request("sevenx_bot_decisions",[{
      match_id:p.matchId,mode:"live",bucket:Date.now(),team1_id:official.team1,team2_id:official.team2,category:"revisao_venda",
      details:{contract:p.contract,market:p.market,proceeds:p.soldCents,holdResult:result.netReturnCents,exitDelta:gain,
        evidence:[{description:`Venda: US$ ${(p.soldCents/100).toFixed(2)}. Manter até a resolução teria retornado US$ ${(result.netReturnCents/100).toFixed(2)}. Diferença da venda: US$ ${(gain/100).toFixed(2)}.`},
          ...result.evidence.map(description=>({description}))]}
    }]);
  }
  const matches=await request("rpc/sevenx_bot_settlement_inputs",{p_ids:Array.from(new Set(positions.map(p=>p.matchId)))}) as ClosedFixture[];
  for (const p of positions) {
    const m=matches.find(row=>row.id===p.matchId&&row.condition===p.conditionId);
    const official=m??matches.find(row=>row.id===p.matchId&&p.contract&&p.contract.kind!=="series");
    if (!official) continue;
    // undefined = Gamma respondeu e o mercado nao existe (id corrompido no escopo); null = falha de rede.
    const result=conditionPattern.test(p.conditionId)?await gamma(p.conditionId,true).catch(()=>null):undefined;
    if (result===null) continue;
    let values:string[]|null=null,index=-1;
    if (result) {
      if (!result.closed) continue;
      let tokens:string[];
      try { tokens=array(result.clobTokenIds); values=array(result.outcomePrices); } catch {continue;}
      if (tokens.length!==2||values.length!==2) continue;
      index=tokens.indexOf(p.tokenId??(p.teamSlot===1?official.token1:official.token2));
      if (index<0) continue;
    } else if (Date.now()-Date.parse(official.endedAt)<2*3600_000) continue; // sem mercado na Polymarket: so resultado oficial, 2 h apos o fim
    const contract=p.contract??{kind:"series"};
    let first:boolean;
    if(contract.kind==="map") {
      const played=official.maps.find(row=>row.slot===contract.slot);
      if(!played&&official.score1+official.score2<contract.slot&&(!values||values.map(Number).join(",")==="0.5,0.5")){
        await complete(p,{id:p.id,kind:"void",netReturnCents:Math.floor(1000/netAsk(1/p.odds)),
          evidence:["A série terminou antes deste mapa. A resolução dividida da Polymarket pagou 50¢ por cota."],recordedAt:Date.now()},official);
        continue;
      }
      if(!played||played.forfeit||!official.provider1||!official.provider2||official.provider1===official.provider2||
        !played.winner||![official.provider1,official.provider2].includes(played.winner))continue;
      first=played.winner===official.provider1;
    } else first=seriesOutcome(contract,official.score1,official.score2);
    if(values&&values.map(Number).sort().join(",")!=="0,1")continue;
    const won=p.teamSlot===1?first:!first;
    if(values&&Number(values[index])!==Number(won))continue;
    const evidence=[`${p.market} → ${p.pick}. CitoAPI confirmou a série ${official.score1}–${official.score2}; ${values?"resolução conferida no token da Polymarket":"mercado sem id válido na Polymarket, liquidado pelo resultado oficial"}.`,
      `${official.rounds} rounds oficiais registrados; ${official.fixLevel?`índice Fix ${official.fixScore} (${official.fixLevel}).`:"índice Fix sem leitura registrada."}`];
    const final:Closure={id:p.id,kind:won?"win":"loss",netReturnCents:won?Math.floor(2000/netAsk(1/p.odds)):0,evidence,recordedAt:Date.now()};
    await complete(p,final,official);
  }
}

if (import.meta.main) console.log(JSON.stringify(await runSevenXSignals()));
