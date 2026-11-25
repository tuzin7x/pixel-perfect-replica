import {describe,expect,it} from "vitest";
import {readFileSync,readdirSync,statSync} from "node:fs";
import {join} from "node:path";

// Since migration 0010_restrict_internal_reads, only admins (and server code
// with service access) can read these tables. Browser code reading them would
// silently get empty results for regular members.
const ADMIN_ONLY=["external_ids","map_pool_periods","player_statistics","shadow_forecasts","market_kickoff_snapshots","notifications","community_posts",
  "liquipedia_roster_snapshots","liquipedia_roster_entries","liquipedia_roster_cache","liquipedia_roster_control","user_presence","arena_coin_grants","member_titles","polymarket_odds_ticks","liquipedia_tournament_links","value_bets_paper","bank_bets","pregame_insight_cache","shared_cache","fixture_schedule_changes",
  "cito_webhook_events","cito_series_vetoes","cito_map_player_stats","cito_odds_observations","faceit_match_observations","liquipedia_media_links",
  "oddspapi_requests","oddspapi_fixture_links","oddspapi_price_points","terminal_initial_signals","server_account_keys","page_views","elite_wallets","telegram_subscribers","bot_chat","bot_moves"];

function files(dir:string):string[]{
  return readdirSync(dir).flatMap(name=>{
    const path=join(dir,name);
    if(statSync(path).isDirectory())return files(path);
    return /\.(ts|tsx)$/.test(name)&&!/\.test\./.test(name)?[path]:[];
  });
}

describe("admin-only tables",()=>{
  const browser=[...files("src/routes"),...files("src/components"),
    "src/lib/queries.ts","src/lib/use-cs2-database-realtime.ts"]
    .filter(p=>!p.startsWith(join("src","routes","api")));
  for(const table of ADMIN_ONLY){
    it(`browser code never reads ${table} directly`,()=>{
      const offenders=browser.filter(p=>
        readFileSync(p,"utf8").includes(`from("${table}")`));
      expect(offenders).toEqual([]);
    });
  }
});
