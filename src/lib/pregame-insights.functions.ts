import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {buildPregameInsight,type HistoricResult,type PregameInsight,type RankedSnapshot} from "@/lib/engine/pregame";
import {teamIdChunks,verifiedPregameResults,historyBeforeKickoff,PREGAME_HISTORY_FROM} from "@/lib/engine/pregame-history";
import {effectiveFixtureStatus,pregamePickEligible,PREGAME_PICK_WINDOW_MS} from "@/lib/schedule-board";
import {assessPregame} from "@/lib/engine/transparent-assessment";
import {modelPassedHoldout} from "@/lib/engine/evidence-level";
import {competitiveContext} from "@/lib/engine/competitive-context";

/**
 * Authenticated pregame dossier. The historical sample is assembled from
 * already-imported 2026 results in the CS2 database, including matches which
 * finished minutes ago. NEVER call a paid match API for each page impression.
 * Returned output is small (one explanation per requested upcoming fixture).
 */
export const getPregameInsights=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds:string[];includeNews?:boolean})=>{
    const ids=input?.matchIds;
    if(!Array.isArray(ids)||ids.length>60||
      ids.some(id=>typeof id!=="string"||
        !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id))) {
      throw new Error("Lista de confrontos inválida.");
    }
    return {matchIds:[...new Set(ids)],includeNews:input.includeNews===true&&ids.length===1};
  })
  .handler(async({context,data})=>{
    const now=Date.now();
    const empty={insights:{} as Record<string,PregameInsight>,
      updatedAt:new Date(now).toISOString(),historicGamesUsed:0};
    if(!data.matchIds.length)return empty;
    const {data:upcoming,error:matchError}=await context.supabase.from("matches")
      .select("id,status,scheduled_at,fetched_at,live_updated_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .in("id",data.matchIds)
      .in("status",["upcoming","live","postponed"])
      .gte("scheduled_at",new Date(now-PREGAME_PICK_WINDOW_MS).toISOString());
    if(matchError)throw new Error("Falha ao identificar os próximos confrontos.");
    // The pick uses pre-kickoff evidence only, so status transitions
    // (rescheduled, awaiting the official start, stale check, live) never
    // erase it. Status only labels the card; it is not a gate on the pick.
    const fixtures=(upcoming??[]).flatMap(m=>{
      if(!pregamePickEligible(m,now)||!m.team1_id||!m.team2_id)return [];
      const status=effectiveFixtureStatus(m,now)??(m.status==="live"?"live":"upcoming");
      return [{...m,status}];
    });
    if(!fixtures.length)return empty;
    const teamIds=[...new Set(fixtures.flatMap(m=>
      [m.team1_id,m.team2_id].filter((id):id is string=>!!id)))];
    const teams=teamIdChunks(teamIds,8);
    const rawResults:HistoricResult[]=[];
    // Each chunk searches both match sides, not a capped global ranking list.
    // Limit only the number of old matches per eight teams. This is enough to
    // reconstruct last 10 form games and recent H2H without loading the whole
    // historical archive into every visitor's browser.
    for(let i=0;i<teams.length;i+=4){
      const results=await Promise.all(teams.slice(i,i+4).map(async ids=>{
        const joined=ids.join(",");
        const {data:history,error}=await context.supabase.from("matches")
          .select("id,status,team1_id,team2_id,team1_score,team2_score,scheduled_at")
          .eq("status","finished")
          .gte("scheduled_at",PREGAME_HISTORY_FROM)
          .lt("scheduled_at",new Date(now).toISOString())
          .or("team1_id.in.("+joined+"),team2_id.in.("+joined+")")
          .order("scheduled_at",{ascending:false})
          .limit(500);
        if(error)throw new Error("Falha ao consultar os resultados históricos confirmados.");
        return (history??[]).map(m=>({
          id:m.id,status:m.status,scheduledAt:m.scheduled_at,
          team1Id:m.team1_id,team2Id:m.team2_id,
          team1Score:m.team1_score,team2Score:m.team2_score,
        } satisfies HistoricResult));
      }));
      for(const group of results)rawResults.push(...group);
    }
    const history=verifiedPregameResults(rawResults,now);

    // Numeric models must have been recorded before the fixture. This read
    // does not run training or produce invented percentages.
    const {data:models,error:predictionError}=await context.supabase
      .from("predictions")
      .select("match_id,created_at,model_version_id,team1_win_prob,is_pre_match,data_quality")
      .in("match_id",fixtures.map(m=>m.id))
      .eq("is_pre_match",true)
      .order("created_at",{ascending:false}).limit(100);
    if(predictionError)throw new Error("Falha ao consultar os palpites registrados.");
    const {data:versions,error:versionsError}=await context.supabase
      .from("model_versions").select("id,status").eq("status","active");
    if(versionsError)throw new Error("Não foi possível conferir aprovação dos modelos.");
    const approved=new Set((versions??[]).map(m=>m.id));
    const byMatch=new Map<string,NonNullable<typeof models>[number]>();
    for(const saved of models??[])if(approved.has(saved.model_version_id)&&!byMatch.has(saved.match_id))
      byMatch.set(saved.match_id,saved);

    // Official dated Valve ranking is a second independent input. Failure
    // leaves historical form intact and should not block the prediction panel.
    let ranking:RankedSnapshot|null=null;
    try{
      const {latestValveRanking}=await import("@/lib/valve-ranking.server");
      const current=await latestValveRanking();
      ranking={publishedOn:current.publishedOn,
        sourceUrl:current.sourceUrl,
        teams:current.teams.map(t=>({name:t.name,position:t.position,points:t.points}))};
    }catch{ /* Historical results are sufficient for a qualitative analysis. */ }

    const insights:Record<string,PregameInsight>={};
    for(const match of fixtures){
      const kickoff=match.scheduled_at?Date.parse(match.scheduled_at):NaN;
      if(!Number.isFinite(kickoff))continue;
      // Every live analysis uses PRE-kickoff evidence only, and excludes
      // results within 24 hours of the fixture to prevent result leakage.
      // A market quote may update in-play, but this baseline never does.
      // Frozen at kickoff: after the planned start nothing newer is used.
      const baselineAt=Math.min(now,kickoff-1);
      const historyAsOf=historyBeforeKickoff(history,kickoff,now);
      const recorded=byMatch.get(match.id);
      const prediction=recorded&&Number.isFinite(Number(recorded.team1_win_prob)) &&
        Date.parse(recorded.created_at)<Date.parse(match.scheduled_at!) &&
        Date.parse(recorded.created_at)<=now
        ?{team1Probability:Number(recorded.team1_win_prob),sufficientData:true,
          modelName:recorded.model_version_id,recordedAt:recorded.created_at}
        :null;
      const insight=buildPregameInsight({
        match:{id:match.id,status:"upcoming",
          scheduledAt:match.scheduled_at,format:match.format,
          team1Id:match.team1_id,team2Id:match.team2_id,
          team1Name:match.team1?.name??null,team2Name:match.team2?.name??null},
        history:historyAsOf,ranking,model:prediction,now:baselineAt,
      });
      const calendar=competitiveContext(historyAsOf.map(h=>({
        id:h.id,team1Id:h.team1Id,team2Id:h.team2Id,
        scheduledAt:h.scheduledAt,team1Score:h.team1Score,team2Score:h.team2Score,
        status:h.status,
      })),{
        id:match.id,team1Id:match.team1_id??"",team2Id:match.team2_id??"",
        scheduledAt:match.scheduled_at??"",
      });
      insight.calendarContext=calendar;
      const quality=(prediction&&recorded?.data_quality&&typeof recorded.data_quality==="object"
        ?recorded.data_quality:{}) as Record<string,unknown>;
      const enriched=recorded?.model_version_id==="cs2-enriched-evidence-v2";
      const estimate=assessPregame(insight,match.team1?.name??"Equipe A",match.team2?.name??"Equipe B",{
        asOf:kickoff,
        // High evidence needs a real temporal holdout; odds never enter here.
        modelValidated:Boolean(prediction)&&modelPassedHoldout(
          enriched?quality["enrichmentHoldoutSize"]:quality["learningHoldoutSize"]??null,
          enriched?quality["enrichmentBrier"]:quality["learningHoldoutBrier"]??null),
      });
      insight.assessment=estimate;
      insight.isLiveAnalysis=match.status==="live";
      // Do not let a VRS-only heuristic masquerade as a data-driven pick.
      const ai=estimate.botViews.find(b=>b.mode==="ai");
      const side=ai&&ai.basis!=="hypothesis"?ai.side:null;
      insight.pickTeamId=side==="team1"?match.team1_id:side==="team2"?match.team2_id:null;
      insight.pickTeamName=side==="team1"?match.team1?.name??null:
        side==="team2"?match.team2?.name??null:null;
      insight.title=insight.pickTeamName?"Tendência: "+insight.pickTeamName:
        estimate.kind==="neutral"?"Sem dados suficientes para estimar":
        "Modelo sem vantagem estatística clara";
      insight.reason=estimate.summary;
      // Remove a ranking-only claim from the case for choosing a winner.
      // Results and verified head-to-head, not prestige, are the rationale.
      insight.strengths=side?[
        (match.team1?.name??"Equipe A")+": "+insight.form1.wins+" vitórias em "+insight.form1.played+" partidas recentes registradas.",
        (match.team2?.name??"Equipe B")+": "+insight.form2.wins+" vitórias em "+insight.form2.played+" partidas recentes registradas.",
        ...(insight.h2h.total>=2?["H2H registrado: "+insight.h2h.team1Wins+" a "+insight.h2h.team2Wins+
          " em "+insight.h2h.total+" séries."]:[]),
      ]:[];
      insight.risks=[
        "Jogos recentes não revelam automaticamente a qualidade do elenco atual ou o mapa selecionado.",
        "Substituições, vetos, desempenho dos jogadores e alterações de preparação exigem fontes confirmadas.",
        ...(estimate.kind!=="recorded_model"?[
          estimate.kind==="preliminary"
            ?"Estimativa preliminar com 1–2 séries: sem percentual, não validada nem calibrada."
            :"Índice exploratório não calibrado; não é estatística de acerto comprovado."]:[]),
      ];
      if(calendar.hasScheduleEvidence){
        insight.evidence.push(...calendar.evidence);
        insight.risks.push(...calendar.uncertainties);
      }
      insight.confidenceLabel=estimate.kind==="recorded_model"?"Modelo registrado":
        estimate.kind==="exploratory_form"?"Exploratório · baixa confiança":
        estimate.kind==="preliminary"?"Preliminar · baixa evidência":"Sem estimativa confiável";
      if(estimate.kind!=="recorded_model"){
        insight.type=side?"form":"balanced";
        insight.probability1=null;
      }
      if(data.includeNews){
        const {findFreshCS2Context}=await import("@/lib/news-context.server");
        insight.newsContext=await findFreshCS2Context(
          match.team1?.name??"",match.team2?.name??"");
      }
      insights[match.id]=insight;
    }
    return {insights,updatedAt:new Date(now).toISOString(),
      historicGamesUsed:history.length};
  });
