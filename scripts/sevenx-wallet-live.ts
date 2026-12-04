import { decodeOrderFilled, ORDER_FILLED_V2_TOPIC, POLYMARKET_V2_EXCHANGES, type RawLog } from "../src/lib/polymarket/live-fill-decode";
import { ingestLiveLogs, liveTokenMapCached, noteCollectorHeartbeat } from "../src/lib/live-fills.server";
import { fastLiveAlerts, type StoredFill } from "../src/lib/fast-alerts.server";

export async function runNativeWalletLive(db: Parameters<typeof ingestLiveLogs>[0]) {
  const endpoint=process.env.SEVENX_POLYGON_WSS??"wss://polygon-bor-rpc.publicnode.com";
  if(!endpoint.startsWith("wss://"))throw new Error("Configure o canal WSS da Polygon.");
  let tokens=new Set((await liveTokenMapCached(db)).map(token=>token.tokenId));
  let subscribed=false, lastHead=Date.now(), lastLog=Date.now(), subscribedAt=0, active=false, checking=false, filtering=false;
  // Uma assinatura de logs por contrato: o publicnode deixou de entregar filtro com vários endereços (2026-12-04, 0 logs sem erro).
  const logSubscriptions=new Map<number,string>();
  let headSubscription:string|null=null;
  const exchanges=[...POLYMARKET_V2_EXCHANGES];
  const HEAD_ID=100;
  let observed=0,selected=0,stored=0,flagged=0, dropped=0;
  const blocks=new Map<string,string>();
  const queue=new Map<string,RawLog>();
  const filterQueue:StoredFill[]=[];
  const socket=new WebSocket(endpoint);

  function request(id:number,params:unknown[]) {
    socket.send(JSON.stringify({jsonrpc:"2.0",id,method:"eth_subscribe",params}));
  }
  function fail(reason:string) {
    console.warn(reason);
    process.exit(1);
  }
  socket.addEventListener("open",()=>{
    exchanges.forEach((address,i)=>request(i+1,["logs",{address,topics:[ORDER_FILLED_V2_TOPIC]}]));
    request(HEAD_ID,["newHeads"]);
  });
  socket.addEventListener("error",()=>fail("WebSocket Polygon indisponível."));
  socket.addEventListener("close",()=>fail("WebSocket Polygon desconectado."));
  socket.addEventListener("message",event=>{
    if(typeof event.data!=="string"||event.data.length>50_000)return;
    try{
      const message=JSON.parse(event.data);
      if(message.id&&message.error){fail("Polygon recusou a assinatura de eventos.");return;}
      if(message.id===HEAD_ID&&typeof message.result==="string")headSubscription=message.result;
      else if(message.id>=1&&message.id<=exchanges.length&&typeof message.result==="string")logSubscriptions.set(message.id,message.result);
      if(logSubscriptions.size===exchanges.length&&headSubscription&&!subscribed){
        subscribed=true;
        subscribedAt=Date.now();
        lastLog=Date.now();
        console.log(JSON.stringify({stream:"polygon",marketsTracked:tokens.size}));
      }
      const subscription=message.params?.subscription;
      const result=message.params?.result;
      if(subscription===headSubscription&&headSubscription&&typeof result?.number==="string"&&typeof result?.timestamp==="string"){
        lastHead=Date.now();
        blocks.set(result.number,result.timestamp);
        if(blocks.size>32)blocks.delete(blocks.keys().next().value!);
      }
      if(!subscription||![...logSubscriptions.values()].includes(subscription)||!result||result.removed)return;
      observed++;
      lastLog=Date.now();
      const fill=decodeOrderFilled(result as RawLog);
      if(!fill||!tokens.has(fill.tokenId))return;
      if(queue.size>=1500){dropped++;return;}
      queue.set(fill.txHash+":"+fill.logIndex,result as RawLog);
      selected++;
    }catch{ /* Ignore malformed upstream frames. */ }
  });

  async function flush(){
    if(active||!queue.size)return;
    active=true;
    const batch=[...queue.entries()].slice(0,200);
    try{
      const result=await ingestLiveLogs(db,batch.map(([,log])=>({...log,blockTimestamp:blocks.get(String(log.blockNumber))??log.blockTimestamp})));
      for(const [key] of batch)queue.delete(key);
      stored+=result.stored;
      for(const row of result.rows){
        if(row.side==="BUY"&&row.usd>=100&&filterQueue.length<1500)filterQueue.push(row);
      }
    }catch(error){console.warn(error instanceof Error?error.message:"Falha ao gravar operações Polygon");}
    finally{active=false;}
  }
  async function filter(){
    if(filtering||!filterQueue.length)return;
    filtering=true;
    const rows=filterQueue.splice(0,150);
    try{
      const result=await fastLiveAlerts(db,rows);
      flagged+=result.events+result.elite;
    }catch(error){
      console.warn(error instanceof Error?error.message:"Falha na classificação ao vivo");
    }finally{filtering=false;}
  }
  setInterval(()=>void flush(),850);
  setInterval(()=>void filter(),850);
  setInterval(async()=>{
    if(Date.now()-lastHead>25_000){fail("Polygon parou de entregar blocos.");return;}
    // A Polymarket tem milhares de OrderFilled por minuto: blocos chegando sem nenhum log = assinatura de logs morreu em silêncio.
    if(subscribed&&Date.now()-subscribedAt>120_000&&Date.now()-lastLog>120_000){fail("Polygon parou de entregar trades (logs) com blocos chegando.");return;}
    if(!subscribed||checking)return;
    checking=true;
    try{
      tokens=new Set((await liveTokenMapCached(db)).map(token=>token.tokenId));
      await noteCollectorHeartbeat(db,tokens.size);
    }catch(error){console.warn(error instanceof Error?error.message:"Falha ao atualizar a lista de tokens.");}
    finally{checking=false;}
  },30_000);
  setInterval(()=>{
    console.log(JSON.stringify({stream:"polygon",observed,selected,stored,flagged,dropped,queued:queue.size}));
    observed=selected=stored=flagged=dropped=0;
  },60_000);
  await new Promise<never>(()=>{});
}
