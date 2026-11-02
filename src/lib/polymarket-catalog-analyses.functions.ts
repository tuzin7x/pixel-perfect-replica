import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {getPolymarketCs2Catalog} from "./polymarket/market-data.server";
import {catalogTeamCandidates,resolveCatalogTeams} from "./polymarket/catalog-team-link";
import {buildPregameInsight,type HistoricResult} from "./engine/pregame";
import {assessPregame,type TransparentAssessment} from "./engine/transparent-assessment";
import {verifiedPregameResults,teamIdChunks,PREGAME_HISTORY_FROM} from "./engine/pregame-history";

export type CatalogGameAnalysis={
  marketId:string;status:"analyzed"|"limited"|"unlinked"|"started";
  team1Matches:number;team1Wins:number;team2Matches:number;team2Wins:number;
  h2h:{total:number;team1Wins:number;team2Wins:number};
  assessment:TransparentAssessment|null;
  explanation:string;
  source:"PandaScore historical series";
};

/**
 * Discover team IDs from real imported CS2 history even when a Gamma series
 * has no corresponding PandaScore fixture. No synthetic team IDs, scores,
 * models or recorded pregame picks. Never backdate an opinion into Bot WinRate.
 */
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
    // Verify the market exists in the official Gamma catalog. Never accept
    // arbitrary teams or matchup identities supplied by a browser.
    const catalog=await getPolymarketCs2Catalog();
    const allow=new Set(data.marketIds);
    const games=catalog.games.filter(g=>allow.has(g.marketId));
    if(!games.length)return empty;

    const names=[...new Set(games.flatMap(g=>[g.team1,g.team2]))];
    const candidates=catalogTeamCandidates(names);
    const rows:Array<{id:string;name:string}>=[];
    for(let i=0;i<candidates.length;i+=80){
      const {data,error}=await context.supabase.from("teams")
        .select("id,name").in("name",candidates.slice(i,i+80)).limit(500);
      if(error)throw new Error("Falha ao identificar equipes históricas.");
      rows.push(...(data??[]));
    }
    const resolved=resolveCatalogTeams(names,rows);
    const teamIds=[...new Set(Object.values(resolved)
      .filter((t):t is {id:string;name:string}=>Boolean(t)).map(t=>t.id))];
    const historyRows:HistoricResult[]=[];
    const groups=teamIdChunks(teamIds,8);
    for(let i=0;i<groups.length;i+=4){
      const batch=await Promise.all(groups.slice(i,i+4).map(async ids=>{
        const joined=ids.join(",");
        const {data,error}=await context.supabase.from("matches")
          .select("id,status,team1_id,team2_id,team1_score,team2_score,scheduled_at")
          .eq("status","finished")
          .gte("scheduled_at",PREGAME_HISTORY_FROM)
          .lt("scheduled_at",new Date(now).toISOString())
          .or("team1_id.in.("+joined+"),team2_id.in.("+joined+")")
          .order("scheduled_at",{ascending:false}).limit(500);
        if(error)throw new Error("Falha ao consultar resultados oficiais anteriores.");
        return (data??[]).map(m=>({
          id:m.id,status:m.status,
          scheduledAt:m.scheduled_at,team1Id:m.team1_id,team2Id:m.team2_id,
          team1Score:m.team1_score,team2Score:m.team2_score,
        } satisfies HistoricResult));
      }));
      for(const group of batch)historyRows.push(...group);
    }
    const verified=verifiedPregameResults(historyRows,now);
    const analyses:Record<string,CatalogGameAnalysis>={};
    for(const game of games){
      const kickoff=Date.parse(game.gameStartTime);
      const team1=resolved[game.team1]??null;
      const team2=resolved[game.team2]??null;
      const base:CatalogGameAnalysis={marketId:game.marketId,status:"unlinked",
        team1Matches:0,team1Wins:0,team2Matches:0,team2Wins:0,
        h2h:{total:0,team1Wins:0,team2Wins:0},assessment:null,
        explanation:"Equipes ainda não identificadas com segurança no histórico.",
        source:"PandaScore historical series"};
      if(!Number.isFinite(kickoff)||kickoff<=now){
        analyses[game.marketId]={...base,status:"started",
          explanation:"O horário previsto já passou; sem confirmação do status não criamos uma análise pré-jogo retroativa."};
        continue;
      }
      if(!team1||!team2||team1.id===team2.id){
        analyses[game.marketId]={...base,explanation:
          "Sem identificação única de "+(!team1?game.team1:!team2?game.team2:"duas equipes distintas")+
          " na base de equipes. Este jogo continua visível, mas não inventamos histórico."};
        continue;
      }
      // Verified match results are timestamped before each future kickoff.
      const history=verified.filter(row=>Date.parse(row.scheduledAt!)<kickoff-24*3600_000);
      const insight=buildPregameInsight({
        match:{id:game.marketId,status:"upcoming",scheduledAt:game.gameStartTime,
          team1Id:team1.id,team2Id:team2.id,team1Name:game.team1,
          team2Name:game.team2,format:game.format},
        history,ranking:null,model:null,now,
      });
      const assessment=assessPregame(insight,game.team1,game.team2);
      const enough=insight.form1.played>=3&&insight.form2.played>=3;
      const status=enough?"analyzed":"limited";
      analyses[game.marketId]={
        ...base,status,
        team1Matches:insight.form1.played,team1Wins:insight.form1.wins,
        team2Matches:insight.form2.played,team2Wins:insight.form2.wins,
        h2h:insight.h2h,assessment,
        explanation:status==="analyzed"
          ?assessment.summary+" Dados de séries reais registradas antes do jogo; índice exploratório, não calibrado."
          :"Histórico das equipes encontrado, mas a amostra é pequena para um percentual confiável. "+
            game.team1+": "+insight.form1.played+" séries; "+game.team2+": "+insight.form2.played+" séries.",
      };
    }
    return {analyses,checkedAt:new Date(now).toISOString()};
  });
