import { createHash, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { assessSevenXSignal, type SevenXEvidence, type SevenXMode } from "../src/lib/engine/sevenx-signal.ts";
import { predictSevenXChallenger, type SportingFeatures } from "../src/lib/engine/sevenx-learning.ts";
import { sevenxLiveMap } from "../src/lib/engine/sevenx-live-map.ts";
import { seriesFromMaps } from "../src/lib/engine/live-win-prob.ts";
import type { EnsembleModel } from "../src/lib/engine/ensemble.ts";
import { marketFair1, MAX_DIVERGENCE, netAsk, takerFeePerShare } from "../src/lib/engine/value-ledger.ts";
import type { Entry, Closure } from "./sevenx-telegram-bank.ts";

type HistoricMatch = {won:boolean;opponent:string;stage:string|null;endsAt:string;lineup?:{id:string;name:string|null}[]};
type Fixture = {
  id: string; status: "upcoming"|"live"; scheduledAt:string; team1:string; team2:string; team1Name:string; team2Name:string;
  condition:string; token1:string; token2:string; quoteOpen:boolean|null; quoteEventAt:string|null;
  stage:string|null; event:string|null; tier:string|null; format:string|null;
  citoSeenAt:string|null; prior:number|null; priorAt:string|null; priorVersion:string|null;
  map:string|null; round:number|null; round1:number|null; round2:number|null; liveAt:string|null;
  series1:number|null; series2:number|null;
  formA:number; formB:number; formSampleA:number; formSampleB:number; memory1:number; memory2:number;
  archive1:HistoricMatch[];archive2:HistoricMatch[];
  providerTeam1:string|null;providerTeam2:string|null;playersAt:string|null;
  players:(Parameters<typeof sevenxLiveMap>[0]["players"][number] & {id:string;team_id:string;nickname:string})[]|null;
  roundEvents:(Parameters<typeof sevenxLiveMap>[0]["events"][number] & {extra?:string})[];
  bomb:boolean|null;
  flow1:number|null; flow2:number|null; elite1:number|null; elite2:number|null; similar1:number|null; similar2:number|null;
  fixLevel:string|null; fixSide:"A"|"B"|null; fixScore:number|null; fixAt:string|null; fixReasons:unknown;
  trained:Partial<Record<SevenXMode,{model:EnsembleModel;featureVersion:string}>>;
};
type Level = {price:string;size:string};
type Book = { asset_id:string;market:string;asks:Level[];bids:Level[] };
type Gamma = { conditionId:string; closed:boolean; clobTokenIds:string|string[]; outcomePrices:string|string[];
  events?:{slug:string}[] };
type Position = { id:string;matchId:string;conditionId:string;teamSlot:1|2;odds:number;openedAt:number };
type ClosedFixture = {id:string;team1:string;team2:string;winner:string;score1:number;score2:number;condition:string;
  token1:string;token2:string;endedAt:string;fixLevel:string|null;fixScore:number|null;rounds:number};
const modeLabels={pre_match:"Pré-match",live:"Ao vivo",fix:"Fix"} as const;
const idOf=(f:Fixture)=>createHash("sha256").update(`${f.id}:${f.condition}`).digest("hex").slice(0,32);
const stamp=(x:string|null)=>Date.parse(x??"");
const tokenPattern=/^\d{30,95}$/;
const conditionPattern=/^0x[0-9a-f]{64}$/;
const number=(n:number|null)=>n ?? 0;
const range=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,x));
const finite=(x:number|null):x is number=>typeof x==="number"&&Number.isFinite(x);
const oddsCache=new Map<string,{at:number;market:Gamma}>();
const evaluated=new Map<string,number>();
const blocked=new Set<string>();

async function gamma(condition:string,fresh=false) {
  const cached=oddsCache.get(condition);
  if (!fresh&&cached&&Date.now()-cached.at<180_000) return cached.market;
  const r=await fetch(`https://gamma-api.polymarket.com/markets?condition_ids=${condition}`,{signal:AbortSignal.timeout(5000)});
  if (!r.ok) return null;
  const rows=await r.json() as Gamma[];
  const market=Array.isArray(rows)?rows.find(item=>item.conditionId?.toLowerCase()===condition):null;
  if (market) {
    if (oddsCache.size>=512) oddsCache.clear();
    oddsCache.set(condition,{at:Date.now(),market});
  }
  return market??null;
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
function values(f:Fixture):SportingFeatures {
  const first=rosterComparison(f,f.providerTeam1,f.archive1,Date.now());
  const second=rosterComparison(f,f.providerTeam2,f.archive2,Date.now());
  return { prior:f.prior ?? NaN,recentForm:f.formSampleA>=3&&f.formSampleB>=3?f.formA/f.formSampleA-f.formB/f.formSampleB:null,
    mapForm:null,rosterContinuity:first&&second?first.continuity-second.continuity:null,rank:null,seriesScore:delta(f.series1,f.series2,3),roundScore:delta(f.round1,f.round2,13),
    playersAlive:null,equipment:null,advantageUpsets:null,moneyShare:directional(f.flow1,f.flow2),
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
  return sevenxLiveMap({a:f.round1,b:f.round2,round:f.round,teams:[f.team1,f.team2],
    players,events,bomb:f.bomb===true&&!bombEnded});
}

function forecast(f:Fixture,mode:SevenXMode,features:SportingFeatures, now:number) {
  const baseAt=stamp(f.priorAt),currentAt=stamp(f.liveAt);
  if (!(features.prior>0&&features.prior<1)||!Number.isFinite(baseAt)) return null;
  const isLive=f.status==="live";
  if (isLive && (!finite(f.round1)||!finite(f.round2)||!(currentAt<=now&&now-currentAt<=30_000))) return null;
  let p=features.prior;
  const trained=f.trained[mode];
  let version=f.priorVersion??"elo-pré-jogo";
  let learned=false;
  if (trained?.model) {
    try { p=predictSevenXChallenger(trained.model,mode,features); version=trained.featureVersion+" · ML"; learned=true; }
    catch { /* Use the active statistical model when the learned profile cannot predict. */ }
  }
  const live=isLive?currentMap(f,now):null;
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
  return {version,probability:pick1?p:1-p,teamId:pick1?f.team1:f.team2,observedAt:isLive?currentAt:baseAt,live};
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

function facts(f:Fixture,mode:SevenXMode,now:number) {
  const evidence:SevenXEvidence[]=[];
  const description=[f.event,f.stage,f.tier?`Tier ${f.tier}`:null,f.format].filter(Boolean).join(" · ");
  const citoAt=f.status==="live"?stamp(f.liveAt):stamp(f.citoSeenAt);
  if (Number.isFinite(citoAt)&&citoAt<=now) evidence.push({source:"cito",observedAt:citoAt,description:
    `${description}${f.status==="live"?` · ${f.map??"Mapa atual"} · ${f.round1}–${f.round2}, round ${f.round??"—"}`:""}`});
  for (const [name, archive, provider] of [[f.team1Name,f.archive1,f.providerTeam1],[f.team2Name,f.archive2,f.providerTeam2]] as const) {
    if (archive?.length) evidence.push({source:"cito",observedAt:now,description:
      `${name}: ${archive.filter(r=>r.won).length} vitória(s) em ${archive.length} série(s) da memória Cito. Último adversário: ${archive[0]?.opponent??"indisponível"}.`});
    const lineup=rosterComparison(f,provider,archive,now);
    if(lineup?.added.length) evidence.push({source:"cito",observedAt:stamp(f.playersAt),description:
      `${name}: ${lineup.added.join(", ")} na escalação atual, comparada ao último quinteto completo registrado pela Cito.`});
  }
  if (mode==="fix"&&Number.isFinite(stamp(f.fixAt))) {
    evidence.push({source:"fix",observedAt:stamp(f.fixAt),description:`Índice Fix ${f.fixScore} · Suspeita alta, indício.`});
    if (Array.isArray(f.fixReasons)) for (const q of f.fixReasons.slice(0,3)) {
      const text=typeof q==="string"?q:typeof q?.text==="string"?q.text:"";
      if (text) evidence.push({source:"fix",observedAt:stamp(f.fixAt),description:text.slice(0,220)});
    }
    if (finite(f.flow1)||finite(f.flow2)) evidence.push({source:"polymarket",observedAt:now,description:
      `Compras observadas em 6 h: US$ ${number(f.flow1).toFixed(2)} × US$ ${number(f.flow2).toFixed(2)}. Elite: US$ ${number(f.elite1).toFixed(2)} × US$ ${number(f.elite2).toFixed(2)}.`});
    if (finite(f.similar1)||finite(f.similar2)) evidence.push({source:"polymarket",observedAt:now,description:
      `Compras de carteiras similares à elite: US$ ${number(f.similar1).toFixed(2)} × US$ ${number(f.similar2).toFixed(2)}.`});
  }
  return evidence;
}

function array(input:string|string[]) { return Array.isArray(input)?input:JSON.parse(input) as string[]; }

export async function runSevenXSignals(ids:string[]|null=null) {
  const request=await connections();
  const positions=await request("internal/bank/open",{},true) as Position[];
  const already=new Set(positions.map(p=>p.id));
  if (blocked.size>2048) blocked.clear();
  if (evaluated.size>1024) evaluated.clear();
  const initial=Date.now();
  const input=await request("rpc/sevenx_bot_signal_input",{p_ids:ids}) as Fixture[];
  const fixtures=input.filter(f=>!already.has(idOf(f))&&!blocked.has(idOf(f))&&
    conditionPattern.test(f.condition)&&tokenPattern.test(f.token1)&&tokenPattern.test(f.token2)&&
    initial-(evaluated.get(f.id)??0)>=(ids?1000:20_000));
  for (const f of fixtures) evaluated.set(f.id,initial);
  const held=input.filter(f=>f.status==="live"&&already.has(idOf(f)));
  const tokens=Array.from(new Set([...fixtures,...held].flatMap(f=>[f.token1,f.token2]).filter(token=>tokenPattern.test(token))));
  const quoteBooks=await books(tokens).catch(()=>new Map<string,Book>());
  const pricedAt=Date.now();
  const rows=[];
  let entries=0;
  for (const f of fixtures) {
    const modes:SevenXMode[]=f.status==="live"?["live","fix"]:["pre_match","fix"];
    const candidates=[];
    const askFor=(token:string)=> {
      const matched=quoteBooks.get(token);
      return price(matched?.market?.toLowerCase()===f.condition?matched:undefined);
    };
    const book1=askFor(f.token1),book2=askFor(f.token2);
    const fair=book1&&book2?marketFair1(book1,book2):null;
    for (const mode of modes) {
      const now=Date.now();
      const feat=values(f);
      const prediction=forecast(f,mode,feat,now);
      const first=prediction?.teamId===f.team1;
      const observed=first?book1:book2;
      const evidence=facts(f,mode,now);
      if (prediction?.live) {
        const map=prediction.live;
        evidence.push({source:"model",observedAt:prediction.observedAt,description:
          `Chance do mapa para ${f.team1Name}: ${(100*map.chance).toFixed(1)}%.${map.currentSide?` Lado atual: ${map.currentSide}.`:""}${map.alive?` Jogadores vivos: ${map.alive.join(" × ")}.`:""}`});
      }
      const decision=assessSevenXSignal({mode,matchStatus:f.status,kickoff:stamp(f.scheduledAt),now,
        forecast:prediction,evidence,fix:f.fixLevel&&f.fixSide?{level:f.fixLevel,teamId:f.fixSide==="A"?f.team1:f.team2,observedAt:stamp(f.fixAt)}:null,
        quote:observed&&prediction&&f.quoteOpen!==false?{...observed,source:"polymarket",conditionId:f.condition,teamId:prediction.teamId,observedAt:pricedAt}:null});
      const fairPicked=fair===null?null:first?fair:1-fair;
      const gap=decision.status==="sinal_simulado" && (fairPicked===null || Math.abs(decision.probability-fairPicked)>MAX_DIVERGENCE);
      if (gap) evidence.push({source:"polymarket",observedAt:pricedAt,description:fairPicked===null?
        "Livro insuficiente nos dois lados para conferir a probabilidade do mercado.":
        `Probabilidade do mercado ${(fairPicked*100).toFixed(1)}%; a divergência excede o limite do filtro de valor do 7x.`});
      rows.push({match_id:f.id,mode,bucket:Math.floor(now/60_000),team1_id:f.team1,team2_id:f.team2,category:gap?"divergencia_mercado":decision.status,
        details:{evidence,phase:f.status,model:prediction?.version??null,memory:[f.memory1,f.memory2],event:f.event,stage:f.stage,tier:f.tier}});
      if (decision.status==="sinal_simulado"&&!gap) candidates.push(decision);
    }
    candidates.sort((a,b)=>b.edge-a.edge);
    const primary=candidates[0];
    if (!primary) continue;
    const market=await gamma(f.condition).catch(()=>null);
    const slug=market?.events?.[0]?.slug??"";
    if (!market || market.closed || !/^[a-z0-9-]{1,180}$/i.test(slug) || Date.now()-pricedAt>20_000) continue;
    const pick1=primary.teamId===f.team1;
    const group=candidates.filter(c=>c.teamId===primary.teamId);
    const evidence=["Entrada simulada · modelo ativo do 7x.",
      `Modos concordantes: ${group.map(c=>modeLabels[c.mode]).join(" · ")}. Modelo: ${primary.modelVersion}.`,
      `Probabilidade ${(100*primary.probability).toFixed(1)}% · compra ${(100*primary.ask).toFixed(1)}¢ · custo com taxa ${(100*primary.cost).toFixed(1)}¢ · EV +${(100*primary.edge).toFixed(1)}%.`,
      ...Array.from(new Set(group.flatMap(c=>c.evidence.map(e=>e.description)))).slice(0,8)];
    const entry:Entry={id:idOf(f),mode:primary.mode,fixture:`${f.team1Name} × ${f.team2Name}`.slice(0,160),market:"Vencedor da série",
      pick:(pick1?f.team1Name:f.team2Name).slice(0,120),odds:primary.decimalOdds,link:`https://polymarket.com/event/${slug}`,
      evidence:evidence.map(line=>line.slice(0,240)),recordedAt:primary.observedAt,quoteAt:primary.quoteAt,
      entryPhase:f.status==="live"?"live":"pre_match",matchId:f.id,conditionId:f.condition,teamSlot:pick1?1:2};
    const result=await request("internal/bank/entry",entry,true);
    if (result?.status==="recorded") {
      entries++;
      rows.push({match_id:f.id,mode:primary.mode,bucket:primary.observedAt,team1_id:f.team1,team2_id:f.team2,
        category:"entrada_simulada",details:{evidence:evidence.map(description=>({description})),phase:f.status,model:primary.modelVersion,
          memory:[f.memory1,f.memory2],event:f.event,stage:f.stage,tier:f.tier}});
    }
    if (result?.status==="recorded"||result?.status==="duplicate") blocked.add(entry.id);
  }
  let sales=0;
  for (const f of held) {
    const p=positions.find(item=>item.id===idOf(f));
    if (!p || !finite(f.round1) || !finite(f.round2) || f.round1+f.round2<6 ||
        (p.teamSlot===1?f.round2-f.round1:f.round1-f.round2)<3) continue;
    const now=Date.now(),reading=forecast(f,"live",values(f),now);
    if (!reading || now-pricedAt>20_000 || p.openedAt>=pricedAt || f.quoteOpen===false) continue;
    const team=p.teamSlot===1?f.team1:f.team2;
    const heldChance=reading.teamId===team?reading.probability:1-reading.probability;
    const book=quoteBooks.get(p.teamSlot===1?f.token1:f.token2);
    const confirmed=book?.market?.toLowerCase()===p.conditionId?book:undefined;
    const best=price(confirmed);
    if (!best || heldChance>=.5 || best.bid-takerFeePerShare(best.bid)-heldChance<.08) continue;
    const shares=20/netAsk(1/p.odds);
    const depth=confirmed!.bids.filter(b=>Number(b.price)===best.bid&&Number(b.size)>0).reduce((sum,b)=>sum+Number(b.size),0);
    if (depth<shares) continue;
    const sell:Closure={id:p.id,kind:"sell",recordedAt:now,exitOdds:1/best.bid,
      netReturnCents:Math.floor(100*shares*(best.bid-takerFeePerShare(best.bid))),evidence:[
        `CitoAPI: ${f.map??"mapa atual"} · ${f.round1}–${f.round2}, round ${f.round??"—"}. O lado da entrada passou a estar atrás no mapa.`,
        `Chance restante do modelo ${(heldChance*100).toFixed(1)}%; oferta de compra Polymarket ${(best.bid*100).toFixed(1)}¢, com liquidez para todas as cotas.`,
        "A saída é uma simulação pelo preço de venda do livro, descontada a taxa."]};
    const result=await request("internal/bank/close",sell,true);
    if(result?.status==="recorded") { sales++; blocked.add(p.id); }
  }
  if (rows.length) {
    const distinct=new Map(rows.map(row=>[`${row.match_id}:${row.mode}:${row.bucket}`,row]));
    await request("sevenx_bot_decisions",Array.from(distinct.values()));
  }
  if (!ids && positions.length) await settle(request,positions);
  if (!ids||entries||sales) {
    const snapshot=await request("internal/bank/snapshot",{},true);
    await request("rpc/sevenx_bot_save_dashboard",{p_entries:snapshot});
  }
  return {fixtures:fixtures.length,seen:input.length,decisions:rows.length,entries,sales};
}

async function settle(request:Awaited<ReturnType<typeof connections>>,positions:Position[]) {
  const matches=await request("rpc/sevenx_bot_settlement_inputs",{p_ids:Array.from(new Set(positions.map(p=>p.matchId)))}) as ClosedFixture[];
  for (const p of positions) {
    const m=matches.find(row=>row.id===p.matchId&&row.condition===p.conditionId);
    if (!m||!conditionPattern.test(p.conditionId)) continue;
    const result=await gamma(p.conditionId,true).catch(()=>null);
    if (!result?.closed) continue;
    let tokens:string[],values:string[];
    try { tokens=array(result.clobTokenIds); values=array(result.outcomePrices); } catch {continue;}
    if (tokens.length!==2||values.length!==2||values.map(Number).sort().join(",")!=="0,1") continue;
    const index=tokens.indexOf(p.teamSlot===1?m.token1:m.token2);
    if (index<0) continue;
    const won=m.winner===(p.teamSlot===1?m.team1:m.team2);
    if (Number(values[index])!==Number(won)) continue;
    const evidence=[`CitoAPI confirmou o placar da série: ${m.score1}–${m.score2}. Polymarket resolveu o mesmo lado.`,
      `${m.rounds} rounds oficiais registrados; ${m.fixLevel?`índice Fix ${m.fixScore} (${m.fixLevel}).`:"índice Fix sem leitura registrada."}`];
    const final:Closure={id:p.id,kind:won?"win":"loss",netReturnCents:won?Math.floor(2000/netAsk(1/p.odds)):0,
      evidence,recordedAt:Date.now()};
    await request("internal/bank/close",final,true);
  }
}

if (import.meta.main) console.log(JSON.stringify(await runSevenXSignals()));
