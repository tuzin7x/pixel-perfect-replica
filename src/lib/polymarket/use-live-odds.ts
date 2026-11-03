import {useEffect,useMemo,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {getPolymarketCs2Odds} from "@/lib/polymarket.functions";
import {applyMarketFrame,parseMarketFrames,realtimeQuoteFromBooks} from "./ws-market";
import type {CLOBBook,QuoteResult} from "./market-data";
import type {PolymarketFetchStats} from "./market-data.server";

export const POLYMARKET_LIVE_QUERY=["polymarket_cs2_realtime"] as const;
const WS_URL="wss://ws-subscriptions-clob.polymarket.com/ws/market";
const PING_MS=10_000;
const BOOK_RECONCILE_MS=4*60_000;
const FALLBACK_MS=45_000;
const FLUSH_MS=1000;
export type OddsStreamStatus="connecting"|"connected"|"reconnecting"|"fallback"|"unavailable";

/**
 * Page-scoped public CLOB WebSocket, using the same shared query for Panel,
 * Odds page and Match detail. An authenticated server response determines
 * which exact token IDs belong to verified CS2 matches.
 *
 * REST is only for initial discovery, slow reconciliation, or WS fallback.
 * Never open a wallet connection, write a position, or submit an order.
 */
export function usePolymarketLiveQuotes(){
  const load=useServerFn(getPolymarketCs2Odds);
  const queryClient=useQueryClient();
  const [stream,setStream]=useState<OddsStreamStatus>("connecting");
  /** Last time the open socket proved alive (any frame or PONG), throttled. */
  const [feedAt,setFeedAt]=useState<number|null>(null);
  const query=useQuery({
    queryKey:POLYMARKET_LIVE_QUERY,
    queryFn:()=>load({data:{matchIds:[]}}),
    staleTime:30_000,
    refetchInterval:stream==="connected"?BOOK_RECONCILE_MS:FALLBACK_MS,
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:true,
    retry:0,
  });
  const signature=useMemo(()=>Object.values(query.data?.quotes??{})
    .filter(q=>/^\d{30,95}$/.test(q.token1)&&/^\d{30,95}$/.test(q.token2))
    .map(q=>q.marketId+":"+q.token1+":"+q.token2)
    .sort().join("|"),[query.data?.quotes]);

  useEffect(()=>{
    if(typeof window==="undefined"||typeof WebSocket==="undefined"){
      setStream("unavailable");return;
    }
    if(!signature){
      setStream("unavailable");return;
    }
    const tokenToMatch=new Map<string,string>();
    for(const pair of signature.split("|")){
      const [marketId,token1,token2]=pair.split(":");
      if(!marketId||!token1||!token2)continue;
      // Always get matching market ownership from original server response.
      const q=Object.values(queryClient.getQueryData<PolymarketFetchStats>(
        POLYMARKET_LIVE_QUERY)?.quotes??{})
        .find(item=>item.marketId===marketId&&
          item.token1===token1&&item.token2===token2);
      if(!q)continue;
      tokenToMatch.set(token1,q.matchId);
      tokenToMatch.set(token2,q.matchId);
    }
    if(!tokenToMatch.size){setStream("unavailable");return;}
    const allow=new Set(tokenToMatch.keys());
    const books=new Map<string,CLOBBook>();
    let active=true;
    let ws:WebSocket|null=null;
    let heartbeat:ReturnType<typeof setInterval>|null=null;
    let watchdog:ReturnType<typeof setInterval>|null=null;
    let reconnect:ReturnType<typeof setTimeout>|null=null;
    let backoff=1000;
    let lastFrameAt=0;
    let lastFeedPush=0;
    const pendingTokens=new Set<string>();
    let flushTimer:ReturnType<typeof setTimeout>|null=null;

    const stopTimers=()=>{
      if(heartbeat!==null){clearInterval(heartbeat);heartbeat=null;}
      if(watchdog!==null){clearInterval(watchdog);watchdog=null;}
    };
    const updateQuote=(ids:Set<string>)=>{
      const matchIds=new Set<string>();
      ids.forEach(token=>{const m=tokenToMatch.get(token);if(m)matchIds.add(m);});
      if(!matchIds.size)return;
      const now=Date.now();
      queryClient.setQueryData<PolymarketFetchStats>(
        POLYMARKET_LIVE_QUERY,current=>{
          if(!current)return current;
          const quotes={...current.quotes};
          let changed=false;
          matchIds.forEach(matchId=>{
            const before=quotes[matchId];
            if(!before)return;
            const next=realtimeQuoteFromBooks(before,books,now);
            if(!next)return;
            if(Date.parse(next.capturedAt)<=Date.parse(before.capturedAt))return;
            quotes[matchId]=next;
            changed=true;
          });
          return changed?{...current,quotes}:current;
        },
      );
    };
    const disconnect=()=>{
      stopTimers();
      try{ws?.close();}catch{/* ignore */}
      ws=null;
    };
    const connect=()=>{
      if(!active)return;
      if(typeof navigator!=="undefined"&&!navigator.onLine){
        setStream("fallback");scheduleReconnect();return;
      }
      setStream(backoff>1000?"reconnecting":"connecting");
      books.clear();
      let socket:WebSocket;
      try{socket=new WebSocket(WS_URL);}
      catch{setStream("fallback");scheduleReconnect();return;}
      ws=socket;
      let gotBook=false;
      socket.onopen=()=>{
        if(!active||ws!==socket)return;
        lastFrameAt=Date.now();
        backoff=1000;
        socket.send(JSON.stringify({
          type:"market",assets_ids:[...allow],
          custom_feature_enabled:true,
        }));
        heartbeat=setInterval(()=>{
          if(socket.readyState===WebSocket.OPEN){
            socket.send("PING");
          }
        },PING_MS);
        watchdog=setInterval(()=>{
          if(Date.now()-lastFrameAt>35_000)socket.close();
        },5000);
      };
      socket.onmessage=(event:MessageEvent)=>{
        if(!active||ws!==socket||typeof event.data!=="string")return;
        lastFrameAt=Date.now();
        if(gotBook&&lastFrameAt-lastFeedPush>=5000){lastFeedPush=lastFrameAt;setFeedAt(lastFrameAt);}
        if(event.data==="PONG")return;
        const frames=parseMarketFrames(event.data);
        const changed=new Set<string>();
        for(const frame of frames){
          if(frame.event_type==="market_resolved"){
            // Once a CS2 outcome resolves, do not show a stale tradeable price.
            const affected=Array.isArray(frame.assets_ids)?
              frame.assets_ids.filter((v):v is string=>typeof v==="string"):
              typeof frame.asset_id==="string"?[frame.asset_id]:[];
            const ids=new Set(affected.map(id=>tokenToMatch.get(id)).filter(
              (v):v is string=>Boolean(v)));
            if(ids.size)queryClient.setQueryData<PolymarketFetchStats>(
              POLYMARKET_LIVE_QUERY,current=>{
                if(!current)return current;
                const quotes={...current.quotes};
                ids.forEach(id=>{
                  if(quotes[id])quotes[id]={
                    ...quotes[id]!,tradeable:false,status:"suspended",
                    team1:null,team2:null,resolved:true,
                  };
                });
                return {...current,quotes};
              });
            continue;
          }
          const tokens=applyMarketFrame(books,frame,allow,Date.now());
          if(tokens.length){
            if(frame.event_type==="book")gotBook=true;
            tokens.forEach(t=>changed.add(t));
          }
        }
        if(gotBook)setStream("connected");
        // Coalesce bursts (~50 deltas/s observed) into one render per second.
        if(changed.size){
          changed.forEach(t=>pendingTokens.add(t));
          if(flushTimer===null)flushTimer=setTimeout(()=>{
            flushTimer=null;
            const ids=new Set(pendingTokens);pendingTokens.clear();
            if(active)updateQuote(ids);
          },FLUSH_MS);
        }
      };
      socket.onerror=()=>{if(ws===socket)socket.close();};
      socket.onclose=()=>{
        if(ws!==socket)return;
        stopTimers();
        ws=null;
        books.clear();
        if(!active)return;
        setFeedAt(null);
        setStream("fallback");
        void queryClient.invalidateQueries({queryKey:POLYMARKET_LIVE_QUERY});
        scheduleReconnect();
      };
    };
    function scheduleReconnect(){
      if(!active||reconnect!==null)return;
      reconnect=setTimeout(()=>{
        reconnect=null;
        connect();
      },backoff);
      backoff=Math.min(30_000,backoff*2);
    }
    const online=()=>{
      if(reconnect!==null){clearTimeout(reconnect);reconnect=null;}
      disconnect();
      backoff=1000;
      connect();
    };
    const visible=()=>{
      if(document.visibilityState==="visible"){
        // Revalidate gaps after browser sleep or suspended tabs.
        void queryClient.invalidateQueries({queryKey:POLYMARKET_LIVE_QUERY});
        if(!ws||ws.readyState!==WebSocket.OPEN)online();
      }
    };
    window.addEventListener("online",online);
    document.addEventListener("visibilitychange",visible);
    connect();
    return ()=>{
      active=false;
      window.removeEventListener("online",online);
      document.removeEventListener("visibilitychange",visible);
      if(reconnect!==null)clearTimeout(reconnect);
      if(flushTimer!==null)clearTimeout(flushTimer);
      disconnect();
    };
  },[signature,queryClient]);

  return {query,stream,isStreaming:stream==="connected",
    /** Null unless the socket is connected; ws-fed quotes are current as of it. */
    feedAt:stream==="connected"?feedAt:null,
    fallbackPollMs:FALLBACK_MS,reconcileMs:BOOK_RECONCILE_MS};
}
