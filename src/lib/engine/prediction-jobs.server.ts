import { buildEloReport, ELO_VERSION, type EloFixture } from "./elo";
import { brierScore, logLoss } from "./metrics";
import { trainLearningModel, LEARNED_VERSION } from "./learning";
import {compareChronologicalElo,type ChallengerReport} from "./elo-challenger";
import {competitiveContext} from "./competitive-context";
import {ENRICHED_MODEL_VERSION} from "./enriched-learning";

/** Model automation: derive predictions ONLY from outcomes recorded before a fixture.
 * Odds and generative AI are intentionally absent. The prediction is immutable.
 *
 * IMPORTANT: Games beginning in the next 6h are eligible only while in the
 * future. The model applies its 24h result embargo to avoid data leakage.
 */
const MAX_TRAINING_ROWS = 5000;
const MODEL_ID = ELO_VERSION;
const MAX_NEW_PREDICTIONS = 24;

type Db = any;
const safeNumber = (n:unknown) => typeof n==="number" && Number.isFinite(n) ? n : null;

export async function loadFixtures(db:Db):Promise<EloFixture[]> {
  const fixtures:EloFixture[]=[];
  for(let i=0;i<MAX_TRAINING_ROWS;i+=1000){
    const {data,error}=await db.from("matches")
      .select("id,team1_id,team2_id,team1_score,team2_score,scheduled_at,status,format")
      // After a full-year backfill, avoid selecting only the oldest 5000
      // archived rows and dropping current fixtures from the model.
      .order("scheduled_at",{ascending:false,nullsFirst:false}).range(i,i+999);
    if(error)throw new Error("Não foi possível carregar histórico para o modelo.");
    for(const m of data??[]){
      fixtures.push({
        id:m.id,team1Id:m.team1_id,team2Id:m.team2_id,
        team1Score:m.team1_score,team2Score:m.team2_score,
        scheduledAt:m.scheduled_at,status:m.status,format:m.format,
      });
    }
    if(!data||data.length<1000)break;
  }
  return fixtures;
}
export interface PredictionJobResult {
  eloChallenger:ChallengerReport;
  enrichedModelEligible:boolean;
  enrichedModelReason:string|null;
  enrichedTrainSize:number;
  enrichedHoldoutSize:number;
  enrichedBrier:number|null;
  enrichedEloBrier:number|null;
  enrichedFaceitSamples:number;
  enrichedAwpySamples:number;
  learnedModelEvaluated:boolean;
  learnedModelEligible:boolean;
  learnedTrainSize:number;
  learnedHoldoutSize:number;
  learnedHoldoutBrier:number|null;
  learnedBaselineBrier:number|null;
  learnedHoldoutLogLoss:number|null;
  learnedHoldoutAccuracy:number|null;
  learnedBaselineAccuracy:number|null;
  historicFixtures:number;
  evaluated:number;
  predictionsInserted:number;
  predictionsResolved:number;
  backtestSaved:boolean;
  skippedReason:string|null;
  botPicksAdded:number;
  botPicksSettled:number;
  botLedgerReady:boolean;
  botLedgerIssue:string|null;
}

export async function updatePredictionHistory():Promise<PredictionJobResult> {
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const fixtures=await loadFixtures(db);
  const report=buildEloReport(fixtures);
  const learned=trainLearningModel(fixtures);
  const challenger=compareChronologicalElo(fixtures);
  let enriched:import("./enrichment-jobs.server").EnrichmentOutcome|null=null;
  let enrichmentIssue:string|null=null;
  try{
    const {evaluateEnrichedModel}=await import("./enrichment-jobs.server");
    enriched=await evaluateEnrichedModel(db,fixtures);
  }catch(error){
    enrichmentIssue=error instanceof Error?error.message.slice(0,180):
      "Falha na avaliação de dados externos.";
  }
  const enrichedReport=enriched?.report;
  const out:PredictionJobResult={
    eloChallenger:challenger,
    historicFixtures:report.finishedCount,evaluated:report.evaluation.count,
    predictionsInserted:0,predictionsResolved:0,backtestSaved:false,skippedReason:null,
    botPicksAdded:0,botPicksSettled:0,botLedgerReady:false,botLedgerIssue:null,
    enrichedModelEligible:enrichedReport?.eligible??false,
    enrichedModelReason:enrichmentIssue??enriched?.reason??"Sem dados externos suficientes.",
    enrichedTrainSize:enrichedReport?.trainCount??0,
    enrichedHoldoutSize:enrichedReport?.holdoutCount??0,
    enrichedBrier:enrichedReport?.modelBrier??null,
    enrichedEloBrier:enrichedReport?.eloBrier??null,
    enrichedFaceitSamples:enrichedReport?.faceitSamples??0,
    enrichedAwpySamples:enrichedReport?.awpySamples??0,
    learnedModelEvaluated:learned!==null,
    learnedModelEligible:learned?.eligible??false,
    learnedTrainSize:learned?.trainingCount??0,
    learnedHoldoutSize:learned?.holdoutCount??0,
    learnedHoldoutBrier:learned?.testBrier??null,
    learnedBaselineBrier:learned?.eloBrier??null,
    learnedHoldoutLogLoss:learned?.testLogLoss??null,
    learnedHoldoutAccuracy:learned?.testAccuracy??null,
    learnedBaselineAccuracy:learned?.eloAccuracy??null,
  };
  if(report.finishedCount<50) {
    out.skippedReason="Amostra insuficiente: são necessários pelo menos 50 resultados válidos.";
    return out;
  }

  const {error:modelError}=await db.from("model_versions").upsert({
    id:MODEL_ID,name:"Elo de séries v1 (odds independentes)",
    description:"Elo reproduzível, embargo mínimo de 24h, walk-forward por data. Sem probabilidades específicas de mapas.",
    params:{k:24,initial:1500,embargoHours:24,minHistory:50,minTeamGames:5},
    status:"active",
  },{onConflict:"id"});
  if(modelError)throw new Error("Não foi possível registrar a versão do modelo.");
  if(learned) {
    const {error:learningError}=await db.from("model_versions").upsert({
      id:LEARNED_VERSION,
      name:"Regressão logística Elo + forma (aprendizado histórico)",
      description:"Treinada sem odds; ativa somente quando supera Elo em calibração e acurácia no teste cronológico.",
      params:{
        coefficients:learned.coefficients,trainedThrough:learned.trainedThrough,
        trainingCount:learned.trainingCount,holdoutCount:learned.holdoutCount,
        holdoutBrier:learned.testBrier,holdoutLogLoss:learned.testLogLoss,
        eloBaselineBrier:learned.eloBrier,eloBaselineLogLoss:learned.eloLogLoss,
        holdoutAccuracy:learned.testAccuracy,eloBaselineAccuracy:learned.eloAccuracy,
        embargoHours:24,
      },
      status:learned.eligible?"active":"draft",
    },{onConflict:"id"});
    if(learningError) throw new Error("Falha ao registrar o modelo treinado.");
  } else {
    // Do not keep yesterday's learned model active after evidence disappears.
    const {error:retireError}=await db.from("model_versions").update({
      status:"draft",
    }).eq("id",LEARNED_VERSION).eq("status","active");
    if(retireError)throw new Error("Falha ao suspender modelo sem validação suficiente.");
  }

  const nowMs=Date.now();
  const qualifying=report.predictions
    .filter(p=>p.sufficientData)
    .filter(p=>{
      const match=fixtures.find(m=>m.id===p.matchId);
      const ms=match?.scheduledAt?Date.parse(match.scheduledAt):NaN;
      return match?.status==="upcoming" && Number.isFinite(ms) &&
        ms>nowMs+60_000 && ms<=nowMs+4*24*60*60_000;
    })
    .slice(0,200);
  if(!qualifying.length)
    out.skippedReason="Nenhum confronto futuro possui histórico validado suficiente por equipe (mínimo de cinco séries por lado, embargo de 24h).";
  if(qualifying.length) {
    // Historical results remain eligible for odds-independent training.
    // Only *publication* of new picks is gated by fresh Polymarket markets.
    const candidateIds=qualifying.map(p=>p.matchId);
    const {data:marketFixtures,error:fixtureError}=await db.from("matches")
      .select("id,status,scheduled_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .in("id",candidateIds).eq("status","upcoming");
    if(fixtureError)throw new Error("Falha ao verificar os confrontos para o filtro Polymarket.");
    const fixtureList=(marketFixtures??[]).map((m:any)=>({
      id:m.id,status:m.status,scheduledAt:m.scheduled_at,format:m.format,
      team1Name:m.team1?.name??"",team2Name:m.team2?.name??"",
    }));
    const {verifiedPolymarketMarket}=await import("@/lib/polymarket/pick-eligibility");
    let approved=new Set<string>();
    try {
      const {getPolymarketQuotesForFixtures}=await import("@/lib/polymarket/market-data.server");
      const result=await getPolymarketQuotesForFixtures(fixtureList);
      approved=new Set(Object.entries(result.quotes)
        .filter(([id,quote])=>verifiedPolymarketMarket(quote,id,Date.now()))
        .map(([id])=>id));
    } catch {
      // Fail closed: the model keeps training but no undocumented picks
      // are published when the market API is down.
      out.skippedReason="Polymarket indisponível: nenhum palpite pré-jogo publicado.";
    }
    const selected=qualifying.filter(p=>approved.has(p.matchId))
      .slice(0,MAX_NEW_PREDICTIONS);
    if(!selected.length&&!out.skippedReason)
      out.skippedReason="Sem partida com mercado de vencedor de série Polymarket aberto, líquido e verificado.";
    const ids=selected.map(p=>p.matchId);
    if(ids.length){
    const {data:already,error}=await db.from("predictions")
      .select("match_id").in("match_id",ids);
    if(error)throw new Error("Não foi possível verificar previsões já registradas.");
    const predicted=new Set((already??[]).map((x:{match_id:string})=>x.match_id));
    const fixtureById=new Map(fixtures.map(m=>[m.id,m]));
    for(const p of selected){
      if(predicted.has(p.matchId))continue;
      const m=fixtureById.get(p.matchId)!;
      const calendar=competitiveContext(fixtures,{
        id:m.id,team1Id:p.team1.id,team2Id:p.team2.id,scheduledAt:m.scheduledAt!,
      });
      const learnedEstimate=learned?.eligible
        ?learned.predict(p.team1.id,p.team2.id):null;
      const enrichedEstimate=enrichedReport?.eligible&&m.scheduledAt
        ?enrichedReport.predict(p.team1.id,p.team2.id,Date.parse(m.scheduledAt)):null;
      const useEnriched=enrichedEstimate!==null&&enrichedEstimate!==undefined&&
        Number.isFinite(enrichedEstimate)&&enrichedEstimate>0&&enrichedEstimate<1;
      const useLearning=!useEnriched&&Boolean(learnedEstimate &&
        learnedEstimate.team1Games>=5 && learnedEstimate.team2Games>=5);
      const probability1=useEnriched?enrichedEstimate!:
        useLearning?learnedEstimate!.probability1:p.probability1;
      const predictionVersion=useEnriched?ENRICHED_MODEL_VERSION:
        useLearning?LEARNED_VERSION:MODEL_ID;
      const quality={
        modelKind:useEnriched?"trained_faceit_awpy":
          useLearning?"trained_logistic":"elo_baseline",
        enrichmentUsed:useEnriched,
        enrichmentHoldoutSize:useEnriched?enrichedReport!.holdoutCount:null,
        enrichmentBrier:useEnriched?enrichedReport!.modelBrier:null,
        enrichmentEloBrier:useEnriched?enrichedReport!.eloBrier:null,
        enrichmentFaceitSamples:useEnriched?enrichedReport!.faceitSamples:null,
        enrichmentAwpySamples:useEnriched?enrichedReport!.awpySamples:null,
        learningHoldoutSize:useLearning?learned!.holdoutCount:null,
        learningHoldoutBrier:useLearning?learned!.testBrier:null,
        trainingGames:report.finishedCount,
        team1Games:p.team1.games,team2Games:p.team2.games,
        historicalCutoff:report.trainingCutoff,
        historicalBacktestSample:report.evaluation.count,
      };
      const values={
        model_version_id:predictionVersion,match_id:p.matchId,is_pre_match:true,
        team1_win_prob:probability1,team2_win_prob:1-probability1,
        // Calibrated confidence requires substantial external validation.
        confidence:null,
        score_distribution:{},map_probabilities:[],
        factors:[{type:"elo_difference",value:p.ratingDifference},
          {type:"verified_calendar_load",value:calendar.team1.last7d-calendar.team2.last7d}],
        data_quality:quality,
        inputs_snapshot:{
          source:"internal_finished_matches",version:predictionVersion,fixtureScheduledAt:m.scheduledAt,
          learnedCoefficients:useLearning?learned!.coefficients:null,
          enrichedCoefficients:useEnriched?enrichedReport!.coefficients:null,
          enrichedTrainedThrough:useEnriched?enrichedReport!.trainedThrough:null,
          enrichedAsOfRule:useEnriched?"snapshot_observed_before_T_minus_24h":null,
          holdoutTrainUntil:useLearning?learned!.trainedThrough:null,
          team1Id:p.team1.id,team2Id:p.team2.id,
          team1Rating:p.team1.rating,team2Rating:p.team2.rating,
          team1Games:p.team1.games,team2Games:p.team2.games,
          embargoHours:24,
          calendarContext:calendar,
          calendarIsDescriptiveOnly:true,
        },
        explanation:useEnriched
          ? "CS2 Intelligence AI V2: Elo + estatísticas FACEIT/Awpy previamente observadas, aprovadas em teste cronológico independente. Sem uso de odds nem dados futuros."
          :useLearning
          ? "Regressão logística treinada com Elo e forma histórica. Validação cronológica fora da amostra; não incorpora odds ou mapas sem dados."
          : "ESSE É MEU PALPITE estatístico: o lado de maior probabilidade segundo Elo sobre séries reais. O calendário é evidência contextual, não ajuste de chance sem validação. Odds não definem o favorito do modelo.",
      };
      const {error:writeError}=await db.from("predictions").insert(values);
      if(writeError)throw new Error("Falha ao registrar uma previsão imutável.");
      out.predictionsInserted++;
    }
    }
  }

  // Resolve only predictions recorded BEFORE the fixture started and with
  // an unequivocal final result. Never edit a recorded probability.
  const {data:open,error:openError}=await db.from("predictions")
    .select("id,match_id,created_at,team1_win_prob")
    .in("model_version_id",[MODEL_ID,LEARNED_VERSION,ENRICHED_MODEL_VERSION]).is("resolved_at",null)
    .order("created_at",{ascending:true}).limit(150);
  if(openError)throw new Error("Não foi possível carregar previsões pendentes.");
  if(open?.length){
    const ids=[...new Set(open.map((r:{match_id:string})=>r.match_id))];
    const {data:finished,error:finishError}=await db.from("matches")
      .select("id,status,team1_id,team2_id,team1_score,team2_score,scheduled_at")
      .in("id",ids).eq("status","finished");
    if(finishError)throw new Error("Falha ao conferir resultados oficiais das previsões.");
    type FinalResult = {
      id:string; status:string; team1_id:string|null; team2_id:string|null;
      team1_score:number|null; team2_score:number|null; scheduled_at:string|null;
    };
    const results=new Map<string,FinalResult>(
      ((finished??[]) as FinalResult[]).map(m=>[m.id,m]));
    for(const row of open){
      const m=results.get(row.match_id);
      if(!m?.team1_id||!m?.team2_id||!m.scheduled_at||
        m.team1_score===null||m.team2_score===null ||
        m.team1_score===m.team2_score)continue;
      // Reject post-start predictions even if they were marked "pre-match".
      if(Date.parse(row.created_at)>=Date.parse(m.scheduled_at))continue;
      const p=Number(row.team1_win_prob);
      if(!Number.isFinite(p)||p<0||p>1)continue;
      const outcome=m.team1_score>m.team2_score?1:0;
      const {error:updateError}=await db.from("predictions").update({
        actual_winner_team_id:outcome===1?m.team1_id:m.team2_id,
        resolved_at:new Date().toISOString(),
        brier:brierScore([{p,outcome:outcome as 0|1}]),
        log_loss:logLoss([{p,outcome:outcome as 0|1}]),
      }).eq("id",row.id).is("resolved_at",null);
      if(updateError)throw new Error("Não foi possível avaliar uma previsão concluída.");
      out.predictionsResolved++;
    }
  }

  // Persist a daily, genuinely walk-forward backtest record, not a metric
  // fabricated from the upcoming fixtures. One snapshot per UTC day.
  if(report.evaluation.count>=20) {
    const today=new Date().toISOString().slice(0,10);
    const {data:existing,error:existingError}=await db.from("backtest_results")
      .select("id").eq("model_version_id",MODEL_ID)
      .gte("evaluated_at",today+"T00:00:00.000Z")
      .lt("evaluated_at",today+"T23:59:59.999Z").limit(1);
    if(existingError)throw new Error("Falha ao conferir backtest diário.");
    if(!existing?.length){
      const {error:writeError}=await db.from("backtest_results").insert({
        model_version_id:MODEL_ID,train_until:report.trainingCutoff,
        test_from:report.evaluation.from,test_until:report.evaluation.to,
        sample_size:report.evaluation.count,brier:report.evaluation.brier,
        log_loss:report.evaluation.logLoss,accuracy:report.evaluation.accuracy,
        calibration:report.evaluation.calibration.map(bin=>({
          from:bin.from,to:bin.to,count:bin.count,
          meanPredicted:Number.isFinite(bin.meanPredicted)?bin.meanPredicted:null,
          observedRate:Number.isFinite(bin.observedRate)?bin.observedRate:null,
        })),
        segment:{method:"walk_forward_24h_embargo",source:"finished_matches",oddsUsed:false},
      });
      if(writeError)throw new Error("Falha ao gravar backtest.");
      out.backtestSaved=true;
    }
  }
  if(learned?.eligible) {
    const today=new Date().toISOString().slice(0,10);
    const {data:old,error:lookError}=await db.from("backtest_results")
      .select("id").eq("model_version_id",LEARNED_VERSION)
      .gte("evaluated_at",today+"T00:00:00.000Z").limit(1);
    if(lookError)throw new Error("Falha ao consultar validações do modelo treinado.");
    if(!old?.length) {
      const {error:saveError}=await db.from("backtest_results").insert({
        model_version_id:LEARNED_VERSION,train_until:learned.trainedThrough,
        test_from:null,test_until:learned.trainedThrough,
        sample_size:learned.holdoutCount,brier:learned.testBrier,
        log_loss:learned.testLogLoss,accuracy:null,calibration:[],
        segment:{
          method:"chronological_holdout_last_25pct",oddsUsed:false,
          eloBaselineBrier:learned.eloBrier,
          eloBaselineLogLoss:learned.eloLogLoss,
          holdoutAccuracy:learned.testAccuracy,
          eloBaselineAccuracy:learned.eloAccuracy,
          trainingCount:learned.trainingCount,
        },
      });
      if(saveError)throw new Error("Falha ao gravar validação do modelo treinado.");
    }
  }
  // Keep the three bot histories distinct from the underlying immutable
  // probability forecasts. A missing migration must not break PandaScore or
  // base predictions, but is reported explicitly to administrators.
  try {
    const {refreshBotWinrate}=await import("@/lib/bot-winrate.server");
    const status=await refreshBotWinrate(db);
    out.botPicksAdded=status.added;
    out.botPicksSettled=status.settled;
    out.botLedgerReady=status.enabled;
    out.botLedgerIssue=status.reason;
  } catch(error){
    out.botLedgerIssue=error instanceof Error?error.message.slice(0,170):
      "Falha na atualização do desempenho dos bots.";
  }
  return out;
}
