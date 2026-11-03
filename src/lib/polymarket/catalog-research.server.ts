import {catalogTeamCandidates,resolveCatalogTeams} from "./catalog-team-link";
import type {PolymarketCatalogGame} from "./market-catalog";
import {buildPregameInsight,rankingKey,type HistoricResult,type RankedSnapshot} from "../engine/pregame";
import {assessPregame,type TransparentAssessment} from "../engine/transparent-assessment";
import {verifiedPregameResults,teamIdChunks,PREGAME_HISTORY_FROM} from "../engine/pregame-history";

export type CatalogResearchRow={
  marketId:string;status:"analyzed"|"limited"|"unlinked"|"started";
  team1Matches:number;team1Wins:number;team2Matches:number;team2Wins:number;
  team1Id:string|null;team2Id:string|null;
  h2h:{total:number;team1Wins:number;team2Wins:number};
  assessment:TransparentAssessment|null;
  explanation:string;source:"PandaScore historical series";
};

/** Same documented, historical-only research engine for dashboard AND
 * signed pregame ledger. Never creates synthetic match rows or percentages.
 */
export async function researchGammaGames(db:any,games:PolymarketCatalogGame[],
  now=Date.now()):Promise<Record<string,CatalogResearchRow>>{
  const names=[...new Set(games.flatMap(g=>[g.team1,g.team2]))];
  if(!names.length)return {};
  const candidates=catalogTeamCandidates(names);
  const rows:Array<{id:string;name:string}>=[];
  for(let i=0;i<candidates.length;i+=80){
    const {data,error}=await db.from("teams")
      .select("id,name").in("name",candidates.slice(i,i+80)).limit(500);
    if(error)throw new Error("Falha ao identificar equipes históricas.");
    rows.push(...(data??[]));
  }
  const resolved=resolveCatalogTeams(names,rows);
  const teamIds=[...new Set(Object.values(resolved)
    .filter((t):t is {id:string;name:string}=>Boolean(t)).map(t=>t.id))];
  const historyRows:HistoricResult[]=[];
  const chunks=teamIdChunks(teamIds,8);
  for(let i=0;i<chunks.length;i+=4){
    const batch=await Promise.all(chunks.slice(i,i+4).map(async ids=>{
      const joined=ids.join(",");
      const {data,error}=await db.from("matches")
        .select("id,status,team1_id,team2_id,team1_score,team2_score,scheduled_at")
        .eq("status","finished").gte("scheduled_at",PREGAME_HISTORY_FROM)
        .lt("scheduled_at",new Date(now).toISOString())
        .or("team1_id.in.("+joined+"),team2_id.in.("+joined+")")
        .order("scheduled_at",{ascending:false}).limit(500);
      if(error)throw new Error("Falha ao consultar resultados anteriores.");
      return (data??[]).map((m:any)=>({
        id:m.id,status:m.status,scheduledAt:m.scheduled_at,
        team1Id:m.team1_id,team2Id:m.team2_id,
        team1Score:m.team1_score,team2Score:m.team2_score,
      } satisfies HistoricResult));
    }));
    for(const batchRows of batch)historyRows.push(...batchRows);
  }
  const verified=verifiedPregameResults(historyRows,now);
  // One dated Valve snapshot per catalog request, not one per match.
  // A failed or stale official source never blocks historical analysis.
  let ranking:RankedSnapshot|null=null;
  try{
    const {latestValveRanking}=await import("../valve-ranking.server");
    const vrs=await latestValveRanking();
    const published=Date.parse(vrs.publishedOn+"T00:00:00Z");
    if(Number.isFinite(published)&&published<=now&&
      now-published<=75*86400_000){
      ranking={publishedOn:vrs.publishedOn,sourceUrl:vrs.sourceUrl,
        teams:vrs.teams.map(t=>({name:t.name,position:t.position,points:t.points}))};
    }
  }catch{ /* Historical data and transparent hypotheses remain available. */ }
  const rankByName=new Map<string,Array<{position:number;points:number}>>();
  for(const row of ranking?.teams??[]){
    const key=rankingKey(row.name);
    rankByName.set(key,[...(rankByName.get(key)??[]),row]);
  }
  const findRank=(name:string)=>{
    const rows=rankByName.get(rankingKey(name));
    return rows?.length===1?{position:rows[0]!.position,points:rows[0]!.points}:null;
  };
  const out:Record<string,CatalogResearchRow>={};
  for(const g of games){
    const kickoff=Date.parse(g.gameStartTime);
    const t1=resolved[g.team1]??null,t2=resolved[g.team2]??null;
    const base:CatalogResearchRow={
      marketId:g.marketId,status:"unlinked",
      team1Matches:0,team1Wins:0,team2Matches:0,team2Wins:0,
      team1Id:t1?.id??null,team2Id:t2?.id??null,
      h2h:{total:0,team1Wins:0,team2Wins:0},assessment:null,
      explanation:"Equipes sem identificação única no histórico.",
      source:"PandaScore historical series",
    };
    // A game that already started keeps its pre-game reading for 8h; it is
    // built only from results before kickoff-24h with now frozen at kickoff.
    if(!Number.isFinite(kickoff)||kickoff<=now-8*3600_000){
      out[g.marketId]={...base,status:"started",explanation:
        "Início previsto já passou. Não criamos um palpite pré-jogo retroativo."};
      continue;
    }
    if(!t1||!t2||t1.id===t2.id){
      // Display three unmistakably speculative opinions without pretending
      // that an unidentified club has an official historical identity.
      const empty=buildPregameInsight({
        match:{id:g.marketId,status:"upcoming",scheduledAt:g.gameStartTime,
          team1Id:null,team2Id:null,team1Name:g.team1,
          team2Name:g.team2,format:g.format},
        history:[],ranking:null,model:null,now:Math.min(now,kickoff-1),
      });
      empty.rank1=findRank(g.team1);
      empty.rank2=findRank(g.team2);
      out[g.marketId]={...base,assessment:assessPregame(empty,g.team1,g.team2,{asOf:kickoff}),
        explanation:empty.rank1&&empty.rank2
          ?"Equipes não vinculadas ao histórico; opinião usa apenas ranking Valve recente, sem percentual calibrado nem registro de acerto."
          :"Sem identificação histórica segura. Escolhas meramente recreativas, sem percentual, stake ou registro de acerto."};
      continue;
    }
    const history=verified.filter(r=>Date.parse(r.scheduledAt!)<kickoff-24*3600_000);
    const insight=buildPregameInsight({
      match:{id:g.marketId,status:"upcoming",scheduledAt:g.gameStartTime,
        team1Id:t1.id,team2Id:t2.id,team1Name:g.team1,
        team2Name:g.team2,format:g.format},
      history,ranking,model:null,now:Math.min(now,kickoff-1),
    });
    const assessment=assessPregame(insight,g.team1,g.team2,{asOf:kickoff});
    const enough=insight.form1.played>=3&&insight.form2.played>=3;
    const status=enough?"analyzed":"limited";
    out[g.marketId]={
      ...base,status,
      team1Matches:insight.form1.played,team1Wins:insight.form1.wins,
      team2Matches:insight.form2.played,team2Wins:insight.form2.wins,
      h2h:insight.h2h,assessment,
      explanation:status==="analyzed"
        ?assessment.summary+" Resultados históricos reais, índice exploratório não calibrado."
        :"Histórico insuficiente para estimativa confiável. "+
          g.team1+": "+insight.form1.played+" séries; "+g.team2+": "+insight.form2.played+" séries.",
    };
  }
  return out;
}
