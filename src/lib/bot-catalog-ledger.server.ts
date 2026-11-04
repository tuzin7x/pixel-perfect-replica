import {getPolymarketCs2Catalog} from "./polymarket/market-data.server";
import {researchGammaGames} from "./polymarket/catalog-research.server";
import {ACTIVE_BOT_MODES} from "./engine/bot-winrate";
import type {TransparentAssessment} from "./engine/transparent-assessment";
import {isCompleteSeriesScore} from "./engine/series";
import {pendingLedgerPages} from "./pending-ledger-pages";

type Db=any;
export type CatalogLedgerSync={added:number;settled:number;abstained:number;eligible:number};

/** The official AI accuracy must not include form-only editorial leans.
 * Only pregame assessments backed by a recorded statistical model qualify.
 */
export function verifiedCatalogAiSignal(
  assessment:TransparentAssessment|null|undefined,
):boolean{
  if(!assessment||assessment.kind!=="recorded_model"||
    !assessment.evidenceGrade||assessment.evidenceGrade.level<2)return false;
  const p=assessment.probability1;
  if(!Number.isFinite(p)||p<=0||p>=1||Math.max(p,1-p)<.58)return false;
  return assessment.botViews.some(v=>v.mode==="ai"&&v.basis==="model"&&
    (v.side==="team1"&&p>=.58||v.side==="team2"&&p<=.42));
}

/** Never submit a catalog decision after the market's scheduled kickoff. */
export function catalogSignalMayBeRecorded(scheduledAt:string,now:number):boolean {
  const kickoff=Date.parse(scheduledAt);
  return Number.isFinite(now)&&Number.isFinite(kickoff)&&kickoff>now+30_000;
}

export function selectVerifiedCatalogResult(pick:{
  team1_id:string;team2_id:string;scheduled_at:string;
},matches:Array<{
  id:string;status:string;format:string|null;scheduled_at:string|null;
  team1_id:string|null;team2_id:string|null;
  team1_score:number|null;team2_score:number|null;
}>):{matchId:string;winnerId:string}|null{
  const scheduled=Date.parse(pick.scheduled_at);
  if(!Number.isFinite(scheduled))return null;
  const eligible=matches.filter(m=>
    m.status==="finished"&&m.team1_id&&m.team2_id&&
    m.team1_id!==m.team2_id&&
    isCompleteSeriesScore(m)&&m.scheduled_at&&
    Math.abs(Date.parse(m.scheduled_at)-scheduled)<=3*3600_000&&
    ((m.team1_id===pick.team1_id&&m.team2_id===pick.team2_id)||
     (m.team1_id===pick.team2_id&&m.team2_id===pick.team1_id)));
  // An ambiguous event cannot be settled by picking a convenient result.
  if(eligible.length!==1)return null;
  const m=eligible[0]!;
  return {matchId:m.id,winnerId:
    m.team1_score!>m.team2_score!?m.team1_id!:m.team2_id!};
}

export async function settleCatalogSignals(db:Db):Promise<number>{
  let settled=0;
  const now=Date.now(),cutoff=new Date(now-60_000).toISOString();
  for await(const pending of pendingLedgerPages<any>(()=>db.from("bot_catalog_signals")
    .select("id,team1_id,team2_id,scheduled_at,picked_team_id,outcome")
    .eq("outcome","pending")
    .lt("scheduled_at",cutoff),"scheduled_at",cutoff,180)){
    const times=pending.map((p:any)=>Date.parse(p.scheduled_at));
    const since=new Date(Math.min(...times)-3*3600_000).toISOString();
    const until=new Date(Math.min(now,Math.max(...times)+3*3600_000)).toISOString();
    const finished:any[]=[];
    // Read the complete candidate window before choosing a result. A matching
    // duplicate on a later page must preserve ambiguity, never score a pick.
    for await(const page of pendingLedgerPages<any>(()=>db.from("matches")
      .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score")
      .eq("status","finished").gte("scheduled_at",since),"scheduled_at",until,1000))
      finished.push(...page);
    for(const pick of pending){
      const matched=selectVerifiedCatalogResult(pick,finished);
      if(!matched)continue;
      const {data:updated,error:updateError}=await db.from("bot_catalog_signals").update({
        outcome:matched.winnerId===pick.picked_team_id?"won":"lost",
        winner_team_id:matched.winnerId,matched_result_id:matched.matchId,
        settled_at:new Date().toISOString(),
      }).eq("id",pick.id).eq("outcome","pending").select("id");
      if(updateError)throw updateError;
      // A second scheduled run may have already closed this market signal.
      settled+=(updated??[]).length;
    }
  }
  return settled;
}

/** Executed only from authenticated server cron. Never run from the browser.
 * Snapshot each bot opinion once before kickoff. A missing pick is recorded
 * as an abstention (no hit/miss) rather than a fictional 50/50 prediction.
 */
export async function refreshCatalogBotSignals(db:Db):Promise<CatalogLedgerSync>{
  const {error:tableError}=await db.from("bot_catalog_signals")
    .select("id").limit(1);
  if(tableError)throw new Error("Cadastro de sinais de pesquisa indisponível.");
  const settled=await settleCatalogSignals(db);
  const now=Date.now();
  const catalog=await getPolymarketCs2Catalog();
  const games=catalog.games.filter(g=>{
    const kickoff=Date.parse(g.gameStartTime);
    return Number.isFinite(kickoff)&&kickoff>now+3*60_000&&
      kickoff<=now+7*86400_000;
  }).slice(0,80);
  if(!games.length)return {added:0,settled,abstained:0,eligible:0};
  const {data:existing,error:existingError}=await db.from("bot_catalog_signals")
    .select("market_id,mode").in("market_id",games.map(g=>g.marketId));
  if(existingError)throw existingError;
  const seen=new Set((existing??[]).map((x:any)=>x.market_id+":"+x.mode));
  const toProcess=games.filter(g=>ACTIVE_BOT_MODES.some(mode=>!seen.has(g.marketId+":"+mode)));
  if(!toProcess.length)return {added:0,settled,abstained:0,eligible:0};
  const analyses=await researchGammaGames(db,toProcess,now);
  const rows:any[]=[];
  let eligible=0,abstained=0;
  for(const g of toProcess){
    const report=analyses[g.marketId];
    if(!report||!report.team1Id||!report.team2Id||
      report.team1Id===report.team2Id||!report.assessment)continue;
    // Record only the AI V2 opinion for future games, preserving legacy entries;
    // keep their evidence quality separate from validated model ROI.
    const canSelect=report.status==="analyzed"&&
      verifiedCatalogAiSignal(report.assessment);
    if(canSelect)eligible++;
    for(const mode of ACTIVE_BOT_MODES){
      if(seen.has(g.marketId+":"+mode))continue;
      const opinion=report.assessment.botViews.find(b=>b.mode===mode);
      if(!opinion)continue;
      const picked=canSelect?(opinion.side==="team1"?report.team1Id:
        opinion.side==="team2"?report.team2Id:null):null;
      if(!picked)abstained++;
      const probability=picked?(opinion.side==="team1"?
        report.assessment.probability1:report.assessment.probability2):null;
      rows.push({
        market_id:g.marketId,event_id:g.eventId,mode,
        team1_name:g.team1,team2_name:g.team2,
        team1_id:report.team1Id,team2_id:report.team2Id,
        picked_team_id:picked,scheduled_at:g.gameStartTime,
        // A neutral 0.5 internal tiebreak is not a calibrated probability.
        form_index:picked?probability:null,
        reason:!canSelect
          ?"Abstenção: sem previsão registrada do modelo com evidência suficiente. "+report.explanation
          :picked
            ?"PALPITE DO MODELO CS2 AI: "+(opinion.side==="team1"?g.team1:g.team2)+
              ". Probabilidade estatística pré-jogo registrada, não é garantia."
            :"Abstenção: modelo sem sinal forte verificável.",
        evidence:[...opinion.evidence,report.explanation].slice(0,12),
        source:picked?"registered_model_opinion":"no_validated_model_signal",
        outcome:picked?"pending":"abstained",
      });
    }
  }
  let added=0;
  for(let i=0;i<rows.length;i+=60){
    // Research is asynchronous. A kickoff may pass while 80 events are
    // analyzed; exclude expired rows before the DB's pre-start constraint.
    const fresh=rows.slice(i,i+60).filter(row=>
      catalogSignalMayBeRecorded(row.scheduled_at,Date.now()));
    if(!fresh.length)continue;
    const {data,error}=await db.from("bot_catalog_signals")
      .upsert(fresh,{
        onConflict:"market_id,mode",ignoreDuplicates:true,
      }).select("id");
    if(error)throw error;
    added+=(data??[]).length;
  }
  return {added,settled,abstained,eligible};
}
