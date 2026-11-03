import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {getPolymarketQuotesForFixtures,getPolymarketCs2Catalog} from "./polymarket/market-data.server";
import type {LocalFixture} from "./polymarket/market-data";
import {effectiveFixtureStatus} from "./schedule-board";

/**
 * Authenticated read-only market data. Browser never contacts a paid API,
 * carries an API key, places orders or sends a wallet transaction.
 * All visitors share process-local TTL caches for Gamma and CLOB requests.
 */
export const getPolymarketCs2Odds=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds?:string[]})=>{
    const ids=input?.matchIds??[];
    if(!Array.isArray(ids)||ids.length>80||ids.some(id=>
      typeof id!=="string"||
      !/^[a-f0-9]{8}-[a-f0-9-]{27,36}$/i.test(id)))
      throw new Error("Lista de partidas inválida.");
    return {matchIds:[...new Set(ids)]};
  })
  .handler(async({context,data})=>{
    const now=Date.now();
    let query=context.supabase.from("matches")
      .select("id,status,scheduled_at,fetched_at,live_updated_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      // Postponed rows qualify only as a fresh, PandaScore-confirmed reschedule.
      .in("status",["upcoming","live","postponed"])
      .gte("scheduled_at",new Date(now-8*3600_000).toISOString())
      .lte("scheduled_at",new Date(now+4*86400_000).toISOString())
      .order("scheduled_at",{ascending:true})
      .limit(data.matchIds.length?80:250);
    if(data.matchIds.length)query=query.in("id",data.matchIds);
    const {data:matches,error}=await query;
    if(error)throw new Error("Não foi possível carregar os confrontos de CS2.");
    const fixtures:LocalFixture[]=(matches??[]).flatMap(m=>{
      const status=effectiveFixtureStatus(m,now);
      return status?[{
        id:m.id,status,scheduledAt:m.scheduled_at,format:m.format,
        team1Name:m.team1?.name??"",team2Name:m.team2?.name??"",
      }]:[];
    });
    return getPolymarketQuotesForFixtures(fixtures);
  });

/**
 * Official discovery-only schedule. Gamma shows many CS2 markets absent
 * from PandaScore. Do NOT imply that a listed event has executable odds
 * or that the three bots made a statistically validated pick.
 */
export const getPolymarketMarketCatalog=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async()=>getPolymarketCs2Catalog());
