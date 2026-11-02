import { buildEloReport, ELO_VERSION, type EloFixture } from "./elo";
import { brierScore, logLoss } from "./metrics";

/** Model automation: derive predictions ONLY from outcomes recorded before a fixture.
 * Odds and generative AI are intentionally absent. The prediction is immutable.
 *
 * IMPORTANT: Games beginning in the next 6h are eligible only while in the
 * future. The model applies its 24h result embargo to avoid data leakage.
 */
const MAX_TRAINING_ROWS = 5000;
const MODEL_ID = ELO_VERSION;
const MAX_NEW_PREDICTIONS = 35;

type Db = any;
const safeNumber = (n:unknown) => typeof n==="number" && Number.isFinite(n) ? n : null;

async function loadFixtures(db:Db):Promise<EloFixture[]> {
  const fixtures:EloFixture[]=[];
  for(let i=0;i<MAX_TRAINING_ROWS;i+=1000){
    const {data,error}=await db.from("matches")
      .select("id,team1_id,team2_id,team1_score,team2_score,scheduled_at,status")
      .order("scheduled_at",{ascending:true,nullsFirst:false}).range(i,i+999);
    if(error)throw new Error("Não foi possível carregar histórico para o modelo.");
    for(const m of data??[]){
      fixtures.push({
        id:m.id,team1Id:m.team1_id,team2Id:m.team2_id,
        team1Score:m.team1_score,team2Score:m.team2_score,
        scheduledAt:m.scheduled_at,status:m.status,
      });
    }
    if(!data||data.length<1000)break;
  }
  return fixtures;
}
export interface PredictionJobResult {
  historicFixtures:number;
  evaluated:number;
  predictionsInserted:number;
  predictionsResolved:number;
  backtestSaved:boolean;
  skippedReason:string|null;
}

export async function updatePredictionHistory():Promise<PredictionJobResult> {
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const fixtures=await loadFixtures(db);
  const report=buildEloReport(fixtures);
  const out:PredictionJobResult={
    historicFixtures:report.finishedCount,evaluated:report.evaluation.count,
    predictionsInserted:0,predictionsResolved:0,backtestSaved:false,skippedReason:null,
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

  const nowMs=Date.now();
  const qualifying=report.predictions
    .filter(p=>p.sufficientData)
    .filter(p=>{
      const match=fixtures.find(m=>m.id===p.matchId);
      const ms=match?.scheduledAt?Date.parse(match.scheduledAt):NaN;
      return match?.status==="upcoming" && Number.isFinite(ms) &&
        ms>nowMs+60_000 && ms<=nowMs+14*24*60*60_000;
    })
    .slice(0,MAX_NEW_PREDICTIONS);
  if(qualifying.length) {
    const ids=qualifying.map(p=>p.matchId);
    const {data:already,error}=await db.from("predictions")
      .select("match_id").eq("model_version_id",MODEL_ID).in("match_id",ids);
    if(error)throw new Error("Não foi possível verificar previsões já registradas.");
    const predicted=new Set((already??[]).map((x:{match_id:string})=>x.match_id));
    const fixtureById=new Map(fixtures.map(m=>[m.id,m]));
    for(const p of qualifying){
      if(predicted.has(p.matchId))continue;
      const m=fixtureById.get(p.matchId)!;
      const quality={
        trainingGames:report.finishedCount,
        team1Games:p.team1.games,team2Games:p.team2.games,
        historicalCutoff:report.trainingCutoff,
        historicalBacktestSample:report.evaluation.count,
      };
      const values={
        model_version_id:MODEL_ID,match_id:p.matchId,is_pre_match:true,
        team1_win_prob:p.probability1,team2_win_prob:p.probability2,
        // Calibrated confidence requires substantial external validation.
        confidence:null,
        score_distribution:{},map_probabilities:[],
        factors:[{type:"elo_difference",value:p.ratingDifference}],
        data_quality:quality,
        inputs_snapshot:{
          source:"internal_finished_matches",version:MODEL_ID,fixtureScheduledAt:m.scheduledAt,
          team1Id:p.team1.id,team2Id:p.team2.id,
          team1Rating:p.team1.rating,team2Rating:p.team2.rating,
          team1Games:p.team1.games,team2Games:p.team2.games,
          embargoHours:24,
        },
        explanation:"Estimativa Elo pré-jogo com histórico real. Não incorpora odds nem mapas sem dados.",
      };
      const {error:writeError}=await db.from("predictions").insert(values);
      if(writeError)throw new Error("Falha ao registrar uma previsão imutável.");
      out.predictionsInserted++;
    }
  }

  // Resolve only predictions recorded BEFORE the fixture started and with
  // an unequivocal final result. Never edit a recorded probability.
  const {data:open,error:openError}=await db.from("predictions")
    .select("id,match_id,created_at,team1_win_prob")
    .eq("model_version_id",MODEL_ID).is("resolved_at",null)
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
  return out;
}
