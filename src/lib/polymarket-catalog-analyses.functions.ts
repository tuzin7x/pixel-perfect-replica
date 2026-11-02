import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {getPolymarketCs2Catalog} from "./polymarket/market-data.server";
import {researchGammaGames,type CatalogResearchRow} from "./polymarket/catalog-research.server";

export type CatalogGameAnalysis=CatalogResearchRow;

/** Read-only pregame analysis; ledger writes are exclusively by signed cron. */
export const getCatalogTeamAnalyses=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:{marketIds:string[]})=>{
    if(!input||!Array.isArray(input.marketIds)||input.marketIds.length>80||
      input.marketIds.some(id=>typeof id!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(id)))
      throw new Error("Mercados inválidos.");
    return {marketIds:[...new Set(input.marketIds)]};
  })
  .handler(async({context,data})=>{
    const now=Date.now();
    const empty={analyses:{} as Record<string,CatalogGameAnalysis>,
      checkedAt:new Date(now).toISOString()};
    if(!data.marketIds.length)return empty;
    const catalog=await getPolymarketCs2Catalog();
    const allow=new Set(data.marketIds);
    const games=catalog.games.filter(g=>allow.has(g.marketId));
    if(!games.length)return empty;
    return {analyses:await researchGammaGames(context.supabase,games,now),
      checkedAt:new Date(now).toISOString()};
  });
