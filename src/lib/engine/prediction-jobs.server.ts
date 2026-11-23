import {scheduleState} from "@/lib/schedule-board";
import { buildEloReport, ELO_VERSION, type EloFixture } from "./elo";
import { brierScore, logLoss } from "./metrics";
import { trainLearningModel, LEARNED_VERSION } from "./learning";
import {compareChronologicalElo,type ChallengerReport} from "./elo-challenger";
import {certifyBo3Elo,ODDSMAKER_BO3_VERSION} from "./odds-maker-bo3";
import {competitiveContext} from "./competitive-context";
import {freezeRecentForm} from "./frozen-recent-form";
import {freezeStageTrajectory} from "./frozen-stage-trajectory";
import {ENRICHED_MODEL_VERSION} from "./enriched-learning";
import {selectUpcoming} from "./prediction-publication";
import {shouldRecordForecastVersion} from "./forecast-publication-gates";
import {verifyForecastIntegrity} from "./forecast-integrity";

/** Model automation: derive predictions ONLY from outcomes recorded before a fixture.
 * Odds and generative AI are intentionally absent. The prediction is immutable.
 *
 * IMPORTANT: Games beginning in the next 6h are eligible only while in the
 * future. The model applies its 24h result embargo to avoid data leakage.
 * Predictions are independent of third-party market coverage and odds.
 */
// Sized for the CS2-era archive (2023-09 onward). The most recent rows are
// read first, so the cap only ever drops the OLDEST history.
const MAX_TRAINING_ROWS = 25_000;
const MODEL_ID = ELO_VERSION;
// A single full sync must cover busy tournament slates; existing forecasts are
// deduplicated before this cap and the database remains append-only.
const MAX_NEW_PREDICTIONS = 100;

type Db = any;
const safeNumber = (n:unknown) => typeof n==="number" && Number.isFinite(n) ? n : null;

/** Audit A8: status the models see; a confirmed reschedule counts as upcoming. */
export function modelStatus(m:{status:string;scheduled_at:string|null;fetched_at?:string|null},now:number):string{
  return m.status==="postponed"&&scheduleState(m as any,now)==="rescheduled"?"upcoming":m.status;
}

export async function loadFixtures(db:Db,now=Date.now()):Promise<EloFixture[]> {
  const fixtures:EloFixture[]=[];
  for(let i=0;i<MAX_TRAINING_ROWS;i+=1000){
    const {data,error}=await db.from("matches")
      .select("id,team1_id,team2_id,team1_score,team2_score,scheduled_at,status,format,tournament_id,stage,fetched_at")
      // After a multi-year backfill, avoid selecting only the oldest
      // archived rows and dropping current fixtures from the model.
      .order("scheduled_at",{ascending:false,nullsFirst:false}).range(i,i+999);
    if(error)throw new Error("Não foi possível carregar histórico para o modelo.");
    for(const m of data??[]){
      fixtures.push({
        id:m.id,team1Id:m.team1_id,team2Id:m.team2_id,
        team1Score:m.team1_score,team2Score:m.team2_score,
        // Audit A8: a CONFIRMED reschedule (PandaScore new time, row rechecked recently: the same
        // `scheduleState` rule the Painel uses) is a forecastable fixture; an unconfirmed
        // postponement stays out.
        scheduledAt:m.scheduled_at,status:modelStatus(m,now),format:m.format,
        tournamentId:m.tournament_id,stage:m.stage,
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
  oddsMakerBo3Eligible:boolean;
  oddsMakerBo3TestCount:number;
  oddsMakerBo3Brier:number|null;
  oddsMakerBo3WilsonLower:number|null;
  oddsMakerBo3Reason:string;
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
  const bo3Audit=certifyBo3Elo(challenger);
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
    oddsMakerBo3Eligible:bo3Audit.eligible,
    oddsMakerBo3TestCount:bo3Audit.testCount,
    oddsMakerBo3Brier:bo3Audit.testBrier,
    oddsMakerBo3WilsonLower:bo3Audit.wilsonLower,
    oddsMakerBo3Reason:bo3Audit.reason,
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
  // This is a separate, predeclared format-specific version. It is NOT the
  // uncertified prospective Elo v1. Only newly frozen BO3 forecasts may use
  // its historical chronological holdout; BO1/BO5 remain outside this gate.
  const {error:oddsError}=await db.from("model_versions").upsert({
    id:ODDSMAKER_BO3_VERSION,
    name:"7x Oddsmaker Elo BO3 · holdout cronológico",
    description:"Elo fixo K=24, embargo de 24h e validação BO3 na partição cronológica final. Evidência retrospectiva, não comprovação prospectiva ou lucro.",
    status:bo3Audit.eligible?"active":"draft",
    params:{...bo3Audit,trainedThrough:report.trainingCutoff,
      oddsUsed:false,liveDataUsed:false,embargoHours:24,
      baselineVersion:MODEL_ID,chronologicalSplit:"60/20/20"},
  },{onConflict:"id"});
  if(oddsError)throw new Error("Falha ao persistir certificação do Oddsmaker BO3.");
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
  // Evaluate ONLY already settled, genuinely pregame Elo predictions as of
  // this recording instant. A read failure must not stop feed synchronization,
  // but must fail closed for public recommendations.
  let prospectiveElo:import("./elo-prospective").EloProspectiveMetrics|null=null;
  try {
    const {loadProspectiveElo}=await import("../elo-prospective.server");
    const audit=await loadProspectiveElo(db,nowMs);
    // A truncated archive is not a valid audit: do not freeze a seemingly
    // passing partial score that a later reader could mistake for approval.
    prospectiveElo=audit.truncated?null:audit.metrics;
  }catch{
    prospectiveElo=null;
  }
  // Collect enough upcoming candidates first; previously registered fixtures
  // are filtered out BEFORE the batch limit is applied.
  const qualifying=selectUpcoming(report.predictions,fixtures,new Set<string>(),
    nowMs,500);
  if(!qualifying.length)
    out.skippedReason="Nenhum confronto futuro com histórico suficiente e equipes verificadas.";
  if(qualifying.length) {
    const selected=qualifying;
    const ids=selected.map(p=>p.matchId);
    if(ids.length){
    const existingByMatch=new Map<string,Set<string>>();
    const frozenOpinions=new Set<string>();
    // Avoid oversize PostgREST URLs if hundreds of future fixtures are loaded.
    for(let i=0;i<ids.length;i+=80){
      const {data:already,error}=await db.from("predictions")
        .select("match_id,model_version_id").in("match_id",ids.slice(i,i+80));
      if(error)throw new Error("Não foi possível verificar previsões já registradas.");
      for(const p of already??[]){
        const versions=existingByMatch.get(p.match_id)??new Set<string>();
        versions.add(p.model_version_id);
        existingByMatch.set(p.match_id,versions);
      }
      const {data:opinions,error:opinionError}=await db.from("pregame_opinions")
        .select("match_id").in("match_id",ids.slice(i,i+80));
      if(opinionError)throw new Error("Falha ao conferir opiniões imutáveis.");
      for(const opinion of opinions??[])frozenOpinions.add(opinion.match_id);
    }
    const fixtureById=new Map(fixtures.map(m=>[m.id,m]));
    // A new, separately validated BO3 version may supersede a still-future
    // Elo v1 snapshot. The old row stays immutable and is never backdated.
    // Do not create duplicate forecasts for the same model/match.
    const remaining=selectUpcoming(selected,fixtures,new Set<string>(),
      Date.now(),500);
    for(const p of remaining){
      if(out.predictionsInserted>=MAX_NEW_PREDICTIONS)break;
      const m=fixtureById.get(p.matchId)!;
      const calendar=competitiveContext(fixtures,{
        id:m.id,team1Id:p.team1.id,team2Id:p.team2.id,scheduledAt:m.scheduledAt!,
      });
      // Descriptive as-of evidence only: these recent results do not alter
      // the existing Elo or choose a side. Freeze before official kickoff.
      const recentForm=freezeRecentForm(
        fixtures,p.team1.id,p.team2.id,nowMs,m.scheduledAt!,
      );
      const stageTrajectory=freezeStageTrajectory(fixtures,{
        id:m.id,tournamentId:m.tournamentId,stage:m.stage,
        team1Id:p.team1.id,team2Id:p.team2.id,scheduledAt:m.scheduledAt!,
      },nowMs);
      const learnedEstimate=learned?.eligible
        ?learned.predict(p.team1.id,p.team2.id):null;
      const enrichedEstimate=enrichedReport?.eligible&&m.scheduledAt
        ?enrichedReport.predict(p.team1.id,p.team2.id,Date.parse(m.scheduledAt)):null;
      const useEnriched=enrichedEstimate!==null&&enrichedEstimate!==undefined&&
        Number.isFinite(enrichedEstimate)&&enrichedEstimate>0&&enrichedEstimate<1;
      const useLearning=!useEnriched&&Boolean(learnedEstimate &&
        learnedEstimate.team1Games>=5 && learnedEstimate.team2Games>=5);
      const useOddsmakerBo3=!useEnriched&&!useLearning&&
        bo3Audit.eligible&&m.format?.toUpperCase()==="BO3";
      // The BO3 model is the SAME calibrated-by-historical-testing Elo
      // probability, not an unvalidated probability boost to force picks.
      const probability1=useEnriched?enrichedEstimate!:
        useLearning?learnedEstimate!.probability1:p.probability1;
      const predictionVersion=useEnriched?ENRICHED_MODEL_VERSION:
        useLearning?LEARNED_VERSION:
        useOddsmakerBo3?ODDSMAKER_BO3_VERSION:MODEL_ID;
      const older=existingByMatch.get(p.matchId);
      if(!shouldRecordForecastVersion(
        older,predictionVersion,frozenOpinions.has(p.matchId)))continue;
      if(!m.scheduledAt||Date.parse(m.scheduledAt)<=Date.now()+60_000)
        continue;
      // Reduce the race with a concurrent T-24h opinion recorder. Never
      // supersede an immutable official opinion by a later model forecast.
      const {data:latestOpinion,error:latestOpinionError}=await db
        .from("pregame_opinions").select("id").eq("match_id",p.matchId).limit(1);
      if(latestOpinionError)throw new Error("Falha na verificação final de opinião.");
      if(latestOpinion?.length)continue;
      const quality={
        modelKind:useEnriched?"trained_faceit_awpy":
          useLearning?"trained_logistic":
          useOddsmakerBo3?"elo_bo3_chronological":"elo_baseline",
        // Frozen BEFORE kickoff. Never certify old forecasts with a later
        // backtest result or use their outcomes to modify this snapshot.
        oddsMakerMethod:useOddsmakerBo3?bo3Audit.method:null,
        oddsMakerFormat:useOddsmakerBo3?"BO3":null,
        oddsMakerTestCount:useOddsmakerBo3?bo3Audit.testCount:null,
        oddsMakerCorrect:useOddsmakerBo3?bo3Audit.correct:null,
        oddsMakerTestBrier:useOddsmakerBo3?bo3Audit.testBrier:null,
        oddsMakerWilsonLower:useOddsmakerBo3?bo3Audit.wilsonLower:null,
        oddsMakerCheckedAt:useOddsmakerBo3?new Date(nowMs).toISOString():null,
        enrichmentUsed:useEnriched,
        enrichmentHoldoutSize:useEnriched?enrichedReport!.holdoutCount:null,
        enrichmentBrier:useEnriched?enrichedReport!.modelBrier:null,
        enrichmentEloBrier:useEnriched?enrichedReport!.eloBrier:null,
        enrichmentFaceitSamples:useEnriched?enrichedReport!.faceitSamples:null,
        enrichmentAwpySamples:useEnriched?enrichedReport!.awpySamples:null,
        learningHoldoutSize:useLearning?learned!.holdoutCount:null,
        learningHoldoutBrier:useLearning?learned!.testBrier:null,
        // Snapshot observed prospectively settled Elo performance only for
        // NEW baseline forecasts. Never add these numbers to older picks.
        eloProspectiveCount:!useLearning&&!useEnriched?prospectiveElo?.n??null:null,
        eloProspectiveDecided:!useLearning&&!useEnriched?prospectiveElo?.decided??null:null,
        eloProspectiveBrier:!useLearning&&!useEnriched?prospectiveElo?.brier??null:null,
        eloProspectiveWilsonLower:!useLearning&&!useEnriched
          ?prospectiveElo?.wilson95?.lower??null:null,
        eloProspectiveCheckedAt:!useLearning&&!useEnriched
          ?new Date(nowMs).toISOString():null,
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
          matchFormat:m.format??null,recentForm,
          // Before-game stage labels and same-event phase history are frozen.
          // These facts are descriptive only and never influence Elo odds.
          matchStage:m.stage??null,stageTrajectory,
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
          :useOddsmakerBo3
          ? "7x Oddsmaker BO3: probabilidade Elo K=24 independente das odds, aferida na última partição cronológica BO3 com embargo de 24h. Validação retrospectiva, não garantia de vitória."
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
  // an unequivocal final result (shared reconciler, also used by live runs).
  {
    const {resolveFinishedPredictions}=await import("@/lib/settlement/settlement.server");
    out.predictionsResolved=(await resolveFinishedPredictions(db)).resolved;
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
