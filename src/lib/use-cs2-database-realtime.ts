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
 */
export type DbStreamState="connecting"|"connected"|"reconnecting";
export const DbStreamContext=createContext<DbStreamState>("connecting");
const KEYS_BY_TABLE:Record<string,readonly (readonly string[])[]>={
  matches:[
    ["matches"],["match"],["finished_matches_for_comparison"],
    ["pregame_dossiers_2026"],["match_pregame_2026"],
    ["elo"],["predictions"],POLYMARKET_LIVE_QUERY,
  ],
  match_maps:[["match_maps"],["match"],["match_context"]],
  team_statistics:[["team_statistics"],["team"]],
  predictions:[["predictions"],["bot_winrate_live"]],
  bot_picks:[["bot_winrate_live"],["predictions"]],
  data_sources:[["data_sources"]],
};
export function useCs2DatabaseRealtime(userId:string|undefined):DbStreamState{
  const queryClient=useQueryClient();
  const [state,setState]=useState<DbStreamState>("connecting");
  useEffect(()=>{
    if(!userId)return;
    let active=true;
    let debounce:ReturnType<typeof setTimeout>|null=null;
    const dirty=new Set<string>();
    const refresh=()=>{
      debounce=null;
      if(!active)return;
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
      if(debounce!==null)clearTimeout(debounce);
      debounce=setTimeout(refresh,700);
    };
    const channel=supabase.channel("cs2-intelligence-db-live");
    for(const table of Object.keys(KEYS_BY_TABLE)){
      // INSERT/UPDATE respect RLS. Avoid DELETE broadcasts because Postgres
      // cannot apply row-level policies to deleted-record payloads.
      channel.on("postgres_changes",{event:"INSERT",schema:"public",table},()=>{
        mark(table);
      });
      channel.on("postgres_changes",{event:"UPDATE",schema:"public",table},()=>{
        mark(table);
      });
    }
    channel.subscribe(status=>{
      if(!active)return;
      if(status==="SUBSCRIBED"){
        setState("connected");
        // The channel may have reconnected after a period offline.
        mark("matches");
        mark("predictions");
        mark("bot_picks");
      }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"){
        setState("reconnecting");
      }
    });
    const onFocus=()=>{if(document.visibilityState==="visible"){
      mark("matches");
      mark("bot_picks");
    }};
    document.addEventListener("visibilitychange",onFocus);
    return ()=>{
      active=false;
      document.removeEventListener("visibilitychange",onFocus);
      if(debounce!==null)clearTimeout(debounce);
      void supabase.removeChannel(channel);
    };
  },[queryClient,userId]);
  return state;
}
