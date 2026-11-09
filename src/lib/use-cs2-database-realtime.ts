import {createContext,useEffect,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {POLYMARKET_LIVE_QUERY} from "@/lib/polymarket/use-live-odds";

/**
 * One authenticated Supabase Realtime channel per logged-in browser session.
 * Notification only: we revalidate through RLS-backed existing queries so
 * websocket payloads cannot bypass server-side data validations.
 *
 * The database must publish the subscribed tables (migration 0002).
 * Existing per-query intervals remain a safe backup for dropped packets,
 * backend outages, or sources without upstream streaming.
 *
 * Database load (Lovable resource alert 2026-11-09: realtime.list_changes was
 * ~27% of DB time; every Realtime subscription is checked against every
 * published change, and each invalidation refetches every active query, even
 * in hidden tabs): the channel is only held while the tab is visible (released
 * after HIDDEN_RELEASE_MS hidden, re-subscribed and fully refreshed on return),
 * and invalidations are flushed at most once per FLUSH_MIN_GAP_MS.
 */
export type DbStreamState="connecting"|"connected"|"reconnecting";
export const DbStreamContext=createContext<DbStreamState>("connecting");
const KEYS_BY_TABLE:Record<string,readonly (readonly string[])[]>={
  // Dossiers are NOT invalidated by `matches` changes (DB incident 2026-11-09): the live
  // sync rewrites fetched_at of every live fixture each run, which refetched every
  // dossier group of every open tab; their own 3-min interval (the server cache TTL)
  // already brings new picks, and a new fixture changes the query key itself.
  matches:[
    ["matches"],["matches_recently_closed"],["match"],["finished_matches_for_comparison"],
    ["elo"],["predictions"],POLYMARKET_LIVE_QUERY,
  ],
  match_maps:[["match_maps"],["match"],["match_context"]],
  team_statistics:[["team_statistics"],["team"]],
  predictions:[["predictions"],["bot_winrate_live"]],
  bot_picks:[["bot_winrate_live"],["predictions"]],
  data_sources:[["data_sources"]],
};
/** At most one invalidation flush per this gap (first change still flushes after FLUSH_DELAY_MS). */
export const FLUSH_MIN_GAP_MS=15_000;
export const FLUSH_DELAY_MS=700;
/** A tab hidden this long releases its Realtime channel (short tab switches keep it). */
export const HIDDEN_RELEASE_MS=60_000;

/** Pure: delay until the next flush, given the last flush time (null = none yet). */
export function flushDelay(now:number,lastFlushAt:number|null):number{
  if(lastFlushAt===null)return FLUSH_DELAY_MS;
  return Math.max(FLUSH_DELAY_MS,lastFlushAt+FLUSH_MIN_GAP_MS-now);
}

export function useCs2DatabaseRealtime(userId:string|undefined):DbStreamState{
  const queryClient=useQueryClient();
  const [state,setState]=useState<DbStreamState>("connecting");
  useEffect(()=>{
    if(!userId)return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>|null=null;
    let lastFlushAt:number|null=null;
    const dirty=new Set<string>();
    const refresh=()=>{
      timer=null;
      if(!active)return;
      lastFlushAt=Date.now();
      const keys=[...dirty].map(item=>JSON.parse(item) as string[]);
      dirty.clear();
      keys.forEach(key=>{
        void queryClient.invalidateQueries({queryKey:key});
      });
    };
    const mark=(table:string)=>{
      for(const key of KEYS_BY_TABLE[table]??[]){
        dirty.add(JSON.stringify(key));
      }
      // Throttle, not debounce: a steady stream of sync UPDATEs can no longer
      // postpone the refresh forever, nor trigger one refetch wave per change.
      if(timer===null)timer=setTimeout(refresh,flushDelay(Date.now(),lastFlushAt));
    };
    let channel:ReturnType<typeof supabase.channel>|null=null;
    let releaseTimer:ReturnType<typeof setTimeout>|null=null;
    let released=false;
    const subscribe=()=>{
      if(channel)return;
      const ch=supabase.channel("cs2-intelligence-db-live");
      for(const table of Object.keys(KEYS_BY_TABLE)){
        // INSERT/UPDATE respect RLS. Avoid DELETE broadcasts because Postgres
        // cannot apply row-level policies to deleted-record payloads.
        ch.on("postgres_changes",{event:"INSERT",schema:"public",table},()=>{
          mark(table);
        });
        ch.on("postgres_changes",{event:"UPDATE",schema:"public",table},()=>{
          mark(table);
        });
      }
      ch.subscribe(status=>{
        if(!active||channel!==ch)return;
        if(status==="SUBSCRIBED"){
          setState("connected");
          // The channel may have reconnected after a period offline, or after
          // being released while hidden: then nothing was heard, refresh all.
          if(released){
            released=false;
            for(const table of Object.keys(KEYS_BY_TABLE))mark(table);
          }else{
            mark("matches");
            mark("predictions");
            mark("bot_picks");
          }
        }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"){
          setState("reconnecting");
        }
      });
      channel=ch;
    };
    const release=()=>{
      releaseTimer=null;
      if(!channel||!active)return;
      const ch=channel;
      channel=null;
      released=true;
      void supabase.removeChannel(ch);
      setState("connecting");
    };
    const onVisibility=()=>{
      if(document.visibilityState==="visible"){
        if(releaseTimer!==null){clearTimeout(releaseTimer);releaseTimer=null;}
        if(channel){
          mark("matches");
          mark("bot_picks");
        }else subscribe();
      }else if(releaseTimer===null){
        releaseTimer=setTimeout(release,HIDDEN_RELEASE_MS);
      }
    };
    if(typeof document==="undefined"||document.visibilityState!=="hidden")subscribe();
    else{released=true;}
    document.addEventListener("visibilitychange",onVisibility);
    return ()=>{
      active=false;
      document.removeEventListener("visibilitychange",onVisibility);
      if(timer!==null)clearTimeout(timer);
      if(releaseTimer!==null)clearTimeout(releaseTimer);
      if(channel)void supabase.removeChannel(channel);
      channel=null;
    };
  },[queryClient,userId]);
  return state;
}
