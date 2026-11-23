import {
  ACTIVE_BOT_MODES,selectBotStrategies,settleVirtualPick,virtualStake,quoteTimestampValid,
  type StrategyInput,
} from "./engine/bot-winrate";
import {rankingKey} from "./engine/pregame";
import {verifiedPolymarketMarket} from "./polymarket/pick-eligibility";
import {missingBotLedgerSchema} from "./bot-ledger-errors";
import {verifyForecastIntegrity} from "./engine/forecast-integrity";
import {prospectiveEloValidated} from "./engine/elo-prospective";
import {ODDSMAKER_BO3_VERSION,validateBo3Evidence} from "./engine/odds-maker-bo3";
import {pickDisplay} from "./pick-display";
import {pickSettlementDecision} from "./engine/settlement";
import {pendingLedgerPages} from "@/lib/settlement/pending-ledger-pages";

type Db=any;
export type BotRefreshStatus={
  enabled:boolean;added:number;settled:number;reviewed:number;reason:string|null;
};
const num=(value:unknown,defaultValue=0)=>{
  const n=typeof value==="number"?value:typeof value==="string"?Number(value):NaN;
  return Number.isFinite(n)?n:defaultValue;
};
const idName=(v:unknown)=>v&&typeof v==="object"?
  String((v as {name?:string}).name??"").trim():"";

/** Idempotent: only `pending` rows are touched, each at most once. Shared by
 * scheduled_full, scheduled_live and browser_live via settleOfficialRecords. */
export async function findMaturedPicks(db:Db):Promise<number> {
  let settled=0;
  for await(const open of pendingLedgerPages<any>(()=>db.from("bot_picks")
    .select("id,match_id,prediction_id,predicted_team_id,created_at,scheduled_at,odds_decimal,stake_units")
    .eq("outcome","pending"),"created_at")){
    const ids=[...new Set(open.map((p:{match_id:string})=>p.match_id))];
    const {data:matches,error:matchError}=await db.from("matches")
      .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score")
      .in("id",ids);
    if(matchError)throw matchError;
    const byId=new Map<string,any>((matches??[]).map((m:any)=>[m.id,m]));
    const predictionIds=[...new Set<string>(open.map((p:any)=>p.prediction_id)
      .filter((id:unknown):id is string=>typeof id==="string"&&!!id))];
    const forecasts=new Map<string,any>();
    if(predictionIds.length){
      const {data:predictions,error:predictionError}=await db.from("predictions")
        .select("id,match_id,inputs_snapshot").in("id",predictionIds);
      if(predictionError)throw predictionError;
      for(const p of predictions??[])forecasts.set(p.id,p);
    }
    for(const pick of open){
      const match=byId.get(pick.match_id);
      if(!match)continue;
      const forecast=forecasts.get(pick.prediction_id);
      const snapshot=forecast?.match_id===pick.match_id?forecast.inputs_snapshot:null;
      const decision=pickSettlementDecision({...pick,
        team1_id:snapshot?.team1Id,team2_id:snapshot?.team2Id},match);
      if(decision.action==="wait")continue;
      const winner=decision.action==="settle"?decision.winnerTeamId:null;
      const decided=settleVirtualPick(pick.predicted_team_id,winner,
        pick.odds_decimal===null?null:num(pick.odds_decimal),
        num(pick.stake_units),decision.action==="void");
      if(decided.status==="pending")continue;
      // A prediction is never rewritten. Only the outcome is updated, once.
      // Parallel cron runs can both read the same pending row. Only the
      // winner of the conditional UPDATE actually settled it. Returning the
      // affected IDs avoids inflating job counters on a lost race.
      const {data:updated,error:updateError}=await db.from("bot_picks").update({
        outcome:decided.status,actual_winner_team_id:
          decided.status==="void"?null:winner,
        settled_at:new Date().toISOString(),profit_units:decided.profitUnits,
      }).eq("id",pick.id).eq("outcome","pending").select("id");
      if(updateError)throw updateError;
      settled+=(updated??[]).length;
    }
  }
  return settled;
}

async function addFuturePicks(db:Db):Promise<number>{
  const now=Date.now();
  // Do not limit the candidate universe to the 300 newest forecasts:
  // archived fixtures can otherwise crowd out still-upcoming matches.
  // Query upcoming fixtures first, then load only their pre-match forecasts.
  const {data:upcoming,error:upcomingError}=await db.from("matches")
    .select("id").eq("status","upcoming")
    .gt("scheduled_at",new Date(now+60_000).toISOString())
    .order("scheduled_at",{ascending:true}).limit(2000);
  if(upcomingError)throw upcomingError;
  if(!upcoming?.length)return 0;
  const forecasts:any[]=[];
  for(let i=0;i<upcoming.length;i+=80){
    const matchIds=upcoming.slice(i,i+80).map((m:{id:string})=>m.id);
    const {data,error}=await db.from("predictions")
      .select("id,match_id,model_version_id,created_at,team1_win_prob,data_quality,inputs_snapshot")
      .eq("is_pre_match",true).in("match_id",matchIds)
      .order("created_at",{ascending:false}).limit(1000);
    if(error)throw error;
    if((data??[]).length===1000)
      throw new Error("Limite de previsões por lote atingido; não é seguro omitir registros.");
    forecasts.push(...(data??[]));
  }
  if(!forecasts.length)return 0;
  // Old predictions are immutable, but can no longer supply new picks when
  // their model was demoted after an out-of-sample regression.
  const versions=[...new Set<string>(forecasts.map((p:{model_version_id:string})=>p.model_version_id))];
  const {data:models,error:modelsError}=await db.from("model_versions")
    .select("id,status").in("id",versions);
  if(modelsError)throw modelsError;
  const activeVersions=new Set<string>((models??[])
    .filter((m:{id:string;status:string})=>m.status==="active")
    .map((m:{id:string})=>m.id));
  const approvedForecasts=forecasts.filter((p:{model_version_id:string})=>
    activeVersions.has(p.model_version_id));
  if(!approvedForecasts.length)return 0;
  const ids=[...new Set(approvedForecasts.map((p:{match_id:string})=>p.match_id))];
  const active=new Map<string,any>();
  for(let i=0;i<ids.length;i+=80){
    const {data:matches,error:matchError}=await db.from("matches")
      .select("id,status,format,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .in("id",ids.slice(i,i+80)).eq("status","upcoming")
      .gt("scheduled_at",new Date(now+60_000).toISOString());
    if(matchError)throw matchError;
    for(const m of matches??[])active.set(m.id,m);
  }
  if(!active.size)return 0;
  const valid=approvedForecasts.filter((p:any)=>{
    const match=active.get(p.match_id);
    if(!match)return false;
    const integrity=verifyForecastIntegrity({
      createdAt:p.created_at,scheduledAt:match.scheduled_at,
      team1Id:match.team1_id,team2Id:match.team2_id,
      snapshot:p.inputs_snapshot,
    });
    // A NEW pick is still created only while the fixture keeps the snapshot's
    // slot order (rule unchanged; the Painel's recorded model requires the
    // same, `pregameIntegrity`). The swapped pair is accepted for settlement
    // and audit only: the probability, side and names below are read by slot.
    return integrity.ok&&!integrity.swapped;
  });
  const uniqueForecasts=new Map<string,any>();
  for(const f of valid)if(!uniqueForecasts.has(f.match_id))
    uniqueForecasts.set(f.match_id,f);
  // A bot WinRate entry must match the EXACT same official qualification
  // shown on the dashboard. Never log an exploratory/low-grade Elo lean as a
  // "qualified" bot pick merely because it passed a weaker holdout gate.
  const {computePregameInsights}=await import("@/lib/opinions/pregame-insights.server");
  const official=await computePregameInsights(db,{
    matchIds:[...uniqueForecasts.keys()],includeNews:false,
  },now);
  for(const [matchId,f] of uniqueForecasts){
    const assessment=official.insights[matchId]?.assessment;
    const side=pickDisplay(assessment).side;
    const match=active.get(matchId);
    const p=num(f.team1_win_prob,NaN);
    if(!assessment||!official.insights[matchId]?.recordedPregameModel||
       !match||!Number.isFinite(p)||
       (side!=="team1"&&side!=="team2")||
       (side==="team1"&&p<=.5)||(side==="team2"&&p>=.5))
      uniqueForecasts.delete(matchId);
  }
  if(!uniqueForecasts.size)return 0;
  const seen=new Set<string>();
  const pickMatchIds=[...uniqueForecasts.keys()];
  for(let i=0;i<pickMatchIds.length;i+=80){
    // Only active modes receive new picks. Reading legacy modes too could
    // return four rows per fixture and exhaust a 100-row response cap.
    const {data:existing,error:existingError}=await db.from("bot_picks")
      .select("match_id,mode").in("match_id",pickMatchIds.slice(i,i+80))
      .in("mode",ACTIVE_BOT_MODES);
    if(existingError)throw existingError;
    for(const x of existing??[])seen.add(x.match_id+":"+x.mode);
  }

  let ranking:import("./valve-ranking.server").ValveRanking|null=null;
  try{
    const {latestValveRanking}=await import("./valve-ranking.server");
    ranking=await latestValveRanking();
  }catch{ /* AI works without the current Valve VRS snapshot. */ }
  const positions=new Map<string,number>();
  for(const t of ranking?.teams??[]){
    const key=rankingKey(t.name);
    const current=positions.get(key);
    if(current===undefined||t.position<current)positions.set(key,t.position);
  }
  // Public market data is OPTIONAL and never determines whether the model
  // records a pre-match pick. A missing/failed quote means zero stake and
  // no recorded market price; it does not erase the statistical forecast.
  let quoteByMatch:Record<string,import("./polymarket/market-data").QuoteResult>={};
  try{
    const {getPolymarketQuotesForFixtures}=
      await import("./polymarket/market-data.server");
    const forOdds=[...uniqueForecasts.keys()]
      .map(id=>active.get(id))
      .filter(Boolean)
      .sort((a:any,b:any)=>String(a.scheduled_at).localeCompare(String(b.scheduled_at)))
      .slice(0,200)
      .map((m:any)=>({
        id:m.id,status:m.status,scheduledAt:m.scheduled_at,format:m.format,
        team1Name:idName(m.team1),team2Name:idName(m.team2),
      }));
    quoteByMatch=(await getPolymarketQuotesForFixtures(forOdds)).quotes;
  }catch{
    // Fail closed for ODDS ONLY: no quote, no stake and no phantom ROI.
    // Pre-match predictions still reach their immutable winrate ledger.
    quoteByMatch={};
  }
  const rightsApproved=process.env["POLYMARKET_PAPER_QUOTES_RIGHTS_APPROVED"]==="true";
  const freshRows:any[]=[];
  for(const [matchId,f] of uniqueForecasts){
    const match=active.get(matchId)!;
    const candidateQuote=quoteByMatch[matchId];
    const observed=verifiedPolymarketMarket(candidateQuote,matchId,Date.now())
      ?candidateQuote:null;
    const quality=(f.data_quality&&typeof f.data_quality==="object")?
      f.data_quality as Record<string,unknown>:{};
    const p=num(f.team1_win_prob,NaN);
    const team1Name=idName(match.team1);
    const team2Name=idName(match.team2);
    if(!team1Name||!team2Name||!match.team1_id||!match.team2_id||
      !Number.isFinite(p))continue;
    const oddsMaker=f.model_version_id===ODDSMAKER_BO3_VERSION&&
      validateBo3Evidence({
        method:quality.oddsMakerMethod,format:quality.oddsMakerFormat,
        testCount:quality.oddsMakerTestCount,correct:quality.oddsMakerCorrect,
        testBrier:quality.oddsMakerTestBrier,
      },match.format);
    const position1=positions.get(rankingKey(team1Name));
    const position2=positions.get(rankingKey(team2Name));
    const input:StrategyInput={
      matchId,kickoffAt:match.scheduled_at,
      team1Id:match.team1_id,team2Id:match.team2_id,
      team1Name,team2Name,team1Probability:p,
      modelVersion:f.model_version_id,
      trainingGames:num(quality.trainingGames),
      backtestSamples:num(quality.historicalBacktestSample),
      team1Games:num(quality.team1Games),team2Games:num(quality.team2Games),
      holdoutCount:oddsMaker?num(quality.oddsMakerTestCount):
        f.model_version_id==="elo-series-v1"?
        (prospectiveEloValidated({
          n:quality.eloProspectiveCount,decided:quality.eloProspectiveDecided,
          brier:quality.eloProspectiveBrier,
          wilsonLower:quality.eloProspectiveWilsonLower,
        })?num(quality.eloProspectiveCount):null):
        f.model_version_id==="cs2-enriched-evidence-v2"?
          num(quality.enrichmentHoldoutSize):
          quality.learningHoldoutSize===null?null:num(quality.learningHoldoutSize),
      holdoutBrier:oddsMaker?num(quality.oddsMakerTestBrier,NaN):
        f.model_version_id==="elo-series-v1"?
        (prospectiveEloValidated({
          n:quality.eloProspectiveCount,decided:quality.eloProspectiveDecided,
          brier:quality.eloProspectiveBrier,
          wilsonLower:quality.eloProspectiveWilsonLower,
        })?num(quality.eloProspectiveBrier,NaN):null):
        f.model_version_id==="cs2-enriched-evidence-v2"?
          num(quality.enrichmentBrier,NaN):
          quality.learningHoldoutBrier===null?null:num(quality.learningHoldoutBrier,NaN),
      calendarEvidence:Array.isArray(f.inputs_snapshot?.calendarContext?.evidence)
        ?f.inputs_snapshot.calendarContext.evidence.filter((x:unknown)=>typeof x==="string").slice(0,6):[],
      marketUnderdogTeamId:observed?.team1&&observed?.team2&&
        Math.abs(observed.team1.decimalOdds-observed.team2.decimalOdds)>=.1
        ?observed.team1.decimalOdds>observed.team2.decimalOdds?match.team1_id:match.team2_id
        :null,
      vrs:ranking&&position1!==undefined&&position2!==undefined
        ?{publishedOn:ranking.publishedOn,team1Position:position1,team2Position:position2}
        :null,
    };
    for(const decision of selectBotStrategies(input,now)){
      const key=matchId+":"+decision.mode;
      if(seen.has(key))continue;
      // No licensed odds source has been connected. NEVER fabricate odds,
      // retroactively import manual user quotes, or invent paper profits.
      const side=rightsApproved&&observed&&observed.tradeable?
        decision.teamId===match.team1_id?observed.team1:observed.team2:null;
      const recordedAt=new Date().toISOString();
      const quote=side&&observed&&quoteTimestampValid(observed.capturedAt,recordedAt)?{
        decimalOdds:side.decimalOdds,
        source:"Polymarket CLOB ASK (simulação)",
        capturedAt:observed.capturedAt,
        licensed:true, // Only after explicit rights approval env flag above.
      }:null;
      const allocation=virtualStake({
        modelProbability:decision.modelProbability,
        modelVersion:f.model_version_id,
        holdoutCount:input.holdoutCount,
        holdoutBrier:input.holdoutBrier,
        quote,kickoffAt:match.scheduled_at,recordedAt,
      });
      freshRows.push({
        mode:decision.mode,match_id:matchId,prediction_id:f.id,
        predicted_team_id:decision.teamId,
        model_version:f.model_version_id,model_probability:decision.modelProbability,
        scheduled_at:match.scheduled_at,reason:decision.reason,
        evidence:[...decision.evidence,
          observed?"Mercado disponível no momento: "+observed.marketUrl:
          "Odds não disponíveis/verificadas no momento; nenhum valor monetário estimado."],
        odds_decimal:quote?.decimalOdds??null,
        odds_source:quote?.source??null,
        odds_captured_at:quote?.capturedAt??null,
        expected_edge:allocation.edge,
        stake_units:allocation.units,
        stake_reason:allocation.reason,
      });
      seen.add(key);
    }
  }
  // Never overwrite settled or pending picks when a model is retrained.
  let added=0;
  for(let i=0;i<freshRows.length;i+=60){
    const slice=freshRows.slice(i,i+60);
    const {data:inserted,error}=await db.from("bot_picks")
      .upsert(slice,{onConflict:"mode,match_id",ignoreDuplicates:true})
      .select("id");
    if(error)throw error;
    // Ignore-duplicates can skip rows added by another cron invocation.
    // Count only actual writes, never inflate the published sync totals.
    added+=(inserted??[]).length;
  }
  return added;
}

/** Called from authenticated PandaScore cron after predictions refresh. */
export async function refreshBotWinrate(db:Db):Promise<BotRefreshStatus>{
  // The database migration is a separate operation on the connected Supabase
  // project. Missing schema is a diagnosable not-ready state, not synthetic
  // performance statistics.
  const {error}=await db.from("bot_picks").select("id").limit(1);
  if(error){
    if(missingBotLedgerSchema(error))return {
      enabled:false,added:0,settled:0,reviewed:0,
      reason:"Migração 0001_bot_winrate_ledger.sql ainda não aplicada.",
    };
    throw error;
  }
  const settled=await findMaturedPicks(db);
  const added=await addFuturePicks(db);
  // Post-match reviews are separate, idempotent records; they never mutate
  // the original probability, evidence or wager snapshot.
  const {reviewSettledPicks}=await import("./postgame-review.server");
  const reviewed=await reviewSettledPicks(db);
  return {enabled:true,added,settled,reviewed,reason:null};
}
