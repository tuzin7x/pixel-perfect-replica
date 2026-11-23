import {BOT_PICKS_PAUSED} from "./bot-pause";
import {ML_PICK_MIN} from "@/lib/engine/ml-pick";
/**
 * Records EVERY 7x Intelligence pre-game pick shown on the Painel, once per
 * fixture, strictly before kickoff (DB trigger stamps the server clock and
 * rejects late inserts). Recording waits until T-24h because the analysis
 * embargoes the last 24h of results: from then on the pick is final and
 * identical to the one the Painel shows. Never retroactive.
 */
import {pickSettlementDecision} from "./engine/settlement";
import {pendingLedgerPages} from "@/lib/settlement/pending-ledger-pages";
import {voidAudit} from "./engine/void-audit";
import {updatePendingOpinion} from "./void-audit.server";
import {financialEligibility,finV2} from "./engine/financial-eligibility";
import {SINGLE_MODEL} from "./engine/single-model";

/** Probability of the picked side from team 1's frozen probability (null when it is not one). */
const pickedProbability=(p1:number|null|undefined,team1Picked:boolean):number|null=>
  typeof p1==="number"&&Number.isFinite(p1)&&p1>0&&p1<1?(team1Picked?p1:1-p1):null;

type Db=any;
export const OPINION_ANALYSIS_VERSION="cs2-intel-pregame-v2";
/** Second analysis snapshot per fixture, taken in the last 3h before kickoff
 * (same table `pregame_analyses`, unique per (match_id, analysis_version)), so
 * the evidence coverage at T-3h can be audited against the first snapshot. */
export const ANALYSIS_T3H_VERSION="cs2-intel-pregame-v2-t3h";
export const ANALYSIS_T3H_WINDOW_MS=3*3600_000;
/** Version of the pick RULES frozen in every record (`inputs.policyVersion`), so
 * results can be split by rule set instead of by date (quant review 2026-11-09).
 * Bump on any change to tiers, thresholds, gates or recording timing.
 * p3 (2026-11-09): agreement gate, ML/ensemble sample gate 5/2, ML display =
 * champion else newest LightGBM, abstention frozen from T-3h.
 * p4 (2026-11-09): the ML tier reads the FIRST forecast its family recorded before
 * kickoff (not the newest version's).
 * p5 (2026-11-09): the ML display family is pre-registered (lgbm_v2, ML_DISPLAY_FAMILY) and
 * ML forecasts are oriented by team ids before use. Earlier rows have
 * no policyVersion (rules up to 2026-11-09, see docs/agents/diario-decisoes.md).
 * p6 (2026-11-09): Elo tiers use the champion shadow number (engine/champion-elo.ts,
 * `inputs.eloSource`), and `inputs.redFlags` (engine/red-flags.ts) is frozen with every
 * record (display/audit only; gates and thresholds unchanged).
 * p7 (2026-11-09, pre-registered in docs/agents/diario-decisoes.md): the ML pick uses only
 * forecasts of versions with the shown version's `params.rev` (`currentRevVersions`, mirror of
 * the family record's `version_current`); no rev -> no ML pick; `inputs.mlRev` is frozen.
 * p8 (2026-11-11, owner decision, pre-registered in docs/agents/diario-decisoes.md): a pick is
 * recorded ONLY with a verified Polymarket price of the chosen side captured at that moment
 * (`reference_odds` > 1). Without one the fixture waits for a market until T-1h and is then
 * recorded as an abstention (`inputs.marketGate`, the side the models had is kept for audit
 * only). A failed price read never becomes an abstention: the fixture is tried again.
 * p9 (2026-11-13, owner decision, pre-registered in docs/agents/diario-decisoes.md): a fixture is
 * recorded only from T-3h (`OPINION_RECORD_WINDOW_MS`). Picks recorded at first sight sat on
 * average 17.9 h before the start, where the Polymarket price is stale and moved 7.6% against
 * the pick until the close (CLV -4.6%, n = 28); entering 1-3 h before had the best CLV.
 * p10 (2026-11-13, owner-requested audit, pre-registered in the diário): with the window opening at
 * T-3h, an abstention was frozen at once even when a model input had not arrived yet (ML forecast
 * of the shown revision, ensemble, recorded Elo). An abstention with a missing input now waits
 * until T-1h (`abstentionWaits`) and is then recorded with `inputs.unavailable`; an abstention
 * with every input present is recorded at once ("the models decided"). Picks are unchanged.
 * p11 (2026-11-14, owner decision, pre-registered in docs/agents/diario-decisoes.md): every fixture of the
 * Painel tiers S, 1, 2 and 3 (PandaScore s/a/b/c) WITH a verified Polymarket price gets a pick. When the
 * tiers above all abstain, it is recorded as a LEAN (`basis: "lean"`, engine/lean-pick.ts): the side of the
 * champion Elo, else the ensemble, else the ML, else recent form (never the odds, R25). Like a p10 abstention,
 * a lean waits until T-1h while a model input is missing. Without a price the p8 gate is unchanged. */
export const PICK_POLICY_VERSION="p13-2026-11-17";
/**
 * p13 (owner, 2026-11-17, pre-registered in the diário): the bot records picks ONLY in the Painel tiers S, 1, 2
 * and 3 (PandaScore s/a/b/c, `LEAN_TIERS`). Every other fixture (tier d or no tier) gets an explicit, immediate
 * abstention "fora do escopo" without running the model, so it never enters the WinRate. Measured before the
 * decision (03-17/11, 108 picks with a real odd): tier d -20.0 u of a -15.1 u total. Everything else from p12 stays.
 */
export const P13_SCOPE_TIERS_ONLY=true;
/* p12 (owner, 2026-11-15; engine/single-model.ts): ONE bot, ONE model. Every pick comes from the champion Elo
 * (validated / moderate tiers and the p11 lean); the ML, ensemble and consensus tiers, the agreement gate and the
 * lean fallbacks are off, and the only model input an abstention or a lean waits for is the Elo. */
/** p10: inputs whose absence makes an abstention "model unavailable" rather than a decision (p12: the Elo only). */
export function missingModelInputs(insight:{mlForecast?:unknown;ensembleP1?:unknown;assessment?:{kind?:string}|null}):string[]{
  const elo=insight.assessment?.kind!=="recorded_model"?["elo"]:[];
  if(SINGLE_MODEL)return elo;
  return [...(!insight.mlForecast?["ml"]:[]),...(typeof insight.ensembleP1!=="number"?["ensemble"]:[]),...elo];
}
/** p10: an abstention waits for missing inputs until T-1h (never reopens a recorded opinion). */
export function abstentionWaits(picked:string|null,missing:readonly string[],scheduledAt:string,now:number):boolean{
  return !picked&&missing.length>0&&Date.parse(scheduledAt)-now>OPINION_ABSTAIN_DEFER_MS;
}
/** p8: what a fixture without a Polymarket price does. `wait` until T-1h, then `abstain`. */
export function marketGate(picked:string|null,hasOdd:boolean,quotesRead:boolean,scheduledAt:string,now:number):"record"|"wait"|"abstain"{
  if(!picked||hasOdd)return "record";
  if(!quotesRead)return "wait";
  return Date.parse(scheduledAt)-now>OPINION_ABSTAIN_DEFER_MS?"wait":"abstain";
}
/** p9: fixtures enter the recording window at T-3h (was T-24h up to p8). */
export const OPINION_RECORD_WINDOW_MS=3*3600_000;
/** Elo-based picks still waiting for the ensemble forecast are recorded at T-1h at the latest. */
export const OPINION_ABSTAIN_DEFER_MS=1*3600_000;
/** An abstention (no bot pick, no ML pick >= 60%) is not frozen until T-3h:
 * the ML forecast for a fixture can arrive after it enters the 24h window, and
 * recording the abstention first would block the ML pick forever. T-3h, not
 * T-1h, since 2026-11-09: predict now runs hourly, and fixtures that a provider
 * started earlier than planned (e.g. 22:08 instead of 23:00+) were left with no
 * record at all. Picks are still recorded at first sight; all before kickoff. */
export const OPINION_ABSTENTION_FREEZE_MS=3*3600_000;
export function deferAbstention(picked:string|null,scheduledAt:string,now:number):boolean{
  return !picked&&Date.parse(scheduledAt)-now>OPINION_ABSTENTION_FREEZE_MS;
}

/** True while an Elo-based pick still lacks the ensemble forecast and kickoff
 * is more than 1h away (then it is recorded without the gate). */
export function deferForEnsemble(basis:string|null,ensembleP1:number|null,scheduledAt:string,now:number):boolean{
  // p12: no agreement gate, so an Elo pick never waits for the ensemble.
  return !SINGLE_MODEL&&!!basis&&["model","moderate","consensus"].includes(basis)&&ensembleP1==null&&
    Date.parse(scheduledAt)-now>OPINION_ABSTAIN_DEFER_MS;
}

/** p11 texts (pt-BR, deterministic; R03: generative AI never writes a pick). */
const pctBr=(p:number)=>String(Math.round(p*1000)/10).replace(".",",");
function leanPercent(l:import("@/lib/engine/lean-pick").LeanPick):string|null{
  if(!l.showPercent||l.p1===null)return null;
  return pctBr(l.side==="team1"?l.p1:1-l.p1);
}
export function leanSummary(l:import("@/lib/engine/lean-pick").LeanPick):string{
  const pct=leanPercent(l);
  return "7x Intelligence AI: inclinação "+(l.source==="form"?"pela forma recente (nenhum modelo disponível)":"do modelo"+(pct?" ("+pct+"% para o time escolhido)":""))+
    ". Jogo dos tiers S, 1, 2 ou 3 com odd na Polymarket: pela regra p11 todo jogo assim tem palpite. Está abaixo dos limiares de confiança dos palpites validados. Não há garantia de vitória.";
}
export function leanEvidence(l:import("@/lib/engine/lean-pick").LeanPick):string{
  const label={elo:"Elo campeão",ensemble:"ensemble calibrado",ml:"Machine Learning",form:"forma recente, sem modelo"}[l.source];
  const pct=leanPercent(l);
  return "INCLINAÇÃO (p11): fonte "+label+(pct?" com "+pct+"%":"")+"; abaixo dos limiares (validado ≥58%, moderado ≥60%, ML ≥60%, ensemble ≥65%). Odds não escolhem o lado.";
}

/** fin-v2 (pre-registered 2026-11-17) frozen next to fin-v1 in the same `inputs.financial` object, as
 * `financial.v2`: fin-v1 stays byte-for-byte the verdict its own cohort reads. */
function withFinV2(v:import("@/lib/engine/financial-eligibility").FinVerdict){
  return {...v,v2:finV2(v)};
}

/** p13: one immediate abstention per out-of-scope fixture (tier d or no tier). No model runs and no price is
 * read: the row only says the bot does not pick outside the tiers S, 1, 2 and 3. Same insert path as every
 * other record (one row per fixture, ignoreDuplicates). */
async function recordOutOfScope(db:Db,fixtures:any[]):Promise<number>{
  if(!fixtures.length)return 0;
  const rows=fixtures.map((m:any)=>({
    match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,picked_team_id:null,
    kind:"neutral",basis:null,evidence_level:0,
    summary:"7x Intelligence AI: jogo fora do escopo do bot. Pela regra p13 o bot só registra palpite nos tiers S, 1, 2 e 3; este jogo fica sem palpite e fora do placar.",
    evidence:["FORA DO ESCOPO (p13): tier "+String(m.tournament?.tier??"desconhecido")+"; o bot só registra palpite nos tiers S, 1, 2 e 3."],
    inputs:{policyVersion:PICK_POLICY_VERSION,unavailable:[],outOfScope:{rule:"p13",tier:m.tournament?.tier??null},probability1:null,oddsUsed:false},
    analysis_version:OPINION_ANALYSIS_VERSION,scheduled_at:m.scheduled_at,
    reference_odds:null,reference_odds_source:null,reference_odds_captured_at:null,
  }));
  let recorded=0;
  for(let i=0;i<rows.length;i+=200){
    const {data,error}=await db.from("pregame_opinions").upsert(rows.slice(i,i+200),{onConflict:"match_id",ignoreDuplicates:true}).select("id");
    if(error)throw error;
    recorded+=(data??[]).length;
  }
  return recorded;
}

/** p14 (owner, 2026-11-23): the old pick bot is PAUSED while the project moves to the match-fixing market monitor.
 * No new pick or abstention is recorded; settlement of the rows already recorded, the Elo shadow and every ledger
 * stay as they are. Turning it back on is an owner decision (set to false, new policy entry in the diário). */
export const P14_PICKS_PAUSED=BOT_PICKS_PAUSED;
export async function recordPregameOpinions(db:Db,now=Date.now(),opts:{paused?:boolean}={}):Promise<{recorded:number;checked:number;waitedForPriceRead?:number;paused?:true}>{
  // Tests of the (paused) recording rules pass `paused:false`; production always uses the policy constant.
  if(opts.paused??P14_PICKS_PAUSED)return{recorded:0,checked:0,paused:true};
  // Page the entire eligible window rather than silently starving fixtures
  // beyond an arbitrary first-page limit. All pages are ordered by
  // (scheduled_at, id) for deterministic traversal. Never record post-kickoff.
  const fixtures:any[]=[];
  // Keyset pagination handles server-side row caps and concurrent fixture
  // inserts without skipping rows. The cutoff is frozen for this run.
  for await(const page of pendingLedgerPages<any>(()=>db.from("matches")
    .select("id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(tier)")
    .in("status",["upcoming","postponed"])
    .not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",new Date(now+60_000).toISOString()),
    "scheduled_at",new Date(now+OPINION_RECORD_WINDOW_MS).toISOString(),300)){
    fixtures.push(...page);
  }
  if(!fixtures.length)return {recorded:0,checked:0};
  // Keep PostgREST IN lists bounded and avoid silent truncation of existing
  // picks (which would otherwise cause duplicate attempts).
  const seen=new Set<string>();
  for(let i=0;i<fixtures.length;i+=200){
    const {data:existing,error:existingError}=await db.from("pregame_opinions")
      .select("match_id").in("match_id",fixtures.slice(i,i+200).map((m:any)=>m.id));
    if(existingError)throw existingError;
    for(const row of existing??[])seen.add(row.match_id);
  }
  const pending=fixtures.filter((m:any)=>!seen.has(m.id)&&m.team1_id!==m.team2_id);
  if(!pending.length)return {recorded:0,checked:fixtures.length};
  // p13: out-of-scope fixtures are recorded as an abstention right away (no model, no price read).
  const {leanTierEligible:inScopeTier}=await import("@/lib/engine/lean-pick");
  const inScope=(m:any)=>!P13_SCOPE_TIERS_ONLY||inScopeTier(m.tournament?.tier??null);
  let recorded=await recordOutOfScope(db,pending.filter((m:any)=>!inScope(m)&&!deferAbstention(null,m.scheduled_at,now)));
  const todo=pending.filter(inScope);
  if(!todo.length)return {recorded,checked:fixtures.length};

  // Market price of the chosen side: since p8 a pick is recorded only with one (it never
  // chooses the side, the tier or a stake).
  let quotes:Record<string,any>={};
  let acquisition:Record<string,string>={};
  let quotesRead=true;
  const {ACQUISITION_FAILURES}=await import("./polymarket/market-data.server");
  try{
    const {getPolymarketQuotesForFixtures}=await import("./polymarket/market-data.server");
    const read=await getPolymarketQuotesForFixtures(todo.map((m:any)=>({
      id:m.id,status:"upcoming",scheduledAt:m.scheduled_at,format:m.format,
      team1Name:m.team1?.name??"",team2Name:m.team2?.name??"",
    })));
    quotes=read.quotes;acquisition=read.acquisition??{};
  }catch{quotes={};acquisition={};quotesRead=false;}
  // Audit Z1: a price is "read" for a fixture only when ITS acquisition succeeded (market absent,
  // no book or invalid quote after a successful read count as read; a failed or unread book does not).
  const priceRead=(id:string)=>{const a=acquisition[id];return quotesRead&&a!==undefined&&!ACQUISITION_FAILURES.has(a as any);};
  let waitedForPriceRead=0;
  const {verifiedPolymarketMarket}=await import("./polymarket/pick-eligibility");
  const {computePregameInsights}=await import("@/lib/opinions/pregame-insights.server");
  for(let i=0;i<todo.length;i+=40){
    const slice=todo.slice(i,i+40);
    const {insights}=await computePregameInsights(db,{matchIds:slice.map((m:any)=>m.id),includeNews:false},now);
    const rows:any[]=[];
    for(const m of slice){
      const insight=insights[m.id];
      const a=insight?.assessment;
      if(!insight||!a)continue;
      const view=a.botViews.find(v=>v.mode==="ai");
      // One pick per fixture: when the bot abstains, the ML forecast recorded
      // before kickoff (>= 60%) becomes the registered pick, basis "ml".
      // Fallback tiers need the moderate sample gate (engine/sample-gate.ts).
      const {fallbackPickSampleOk}=await import("@/lib/engine/sample-gate");
      const sampleOk=fallbackPickSampleOk(insight.form1,insight.form2);
      const ml=!SINGLE_MODEL&&!view?.side&&sampleOk&&insight.mlForecast&&Math.max(insight.mlForecast.p1,1-insight.mlForecast.p1)>=ML_PICK_MIN?insight.mlForecast:null;
      // Last fallback (owner-approved): calibrated ensemble >= 65%, never when
      // the agreement gate removed an Elo pick (models conflict -> abstain).
      const {ensemblePickView}=await import("@/lib/engine/ensemble-pick");
      const ens=!SINGLE_MODEL&&!view?.side&&!ml?ensemblePickView(insight.ensembleP1??null,"",
        "",insight.agreementGate?.removed===true,sampleOk):null;
      // p11 (owner, 2026-11-14): tiers S, 1, 2 and 3 never abstain for confidence when the market has a
      // price: the models' lean becomes the pick (Elo > ensemble > ML > form; odds never choose).
      const {leanPick,leanTierEligible,leanWaits,formLeanP1}=await import("@/lib/engine/lean-pick");
      const tier=(m.tournament?.tier??null) as string|null;
      const eloP1=a.kind==="recorded_model"?a.probability1:null;
      // p12: the lean is the Elo's side only (no ensemble, ML or form fallback).
      const lean=!view?.side&&!ml&&!ens&&leanTierEligible(tier)?leanPick(SINGLE_MODEL
        ?{eloP1,ensembleP1:null,mlP1:null,formP1:null,sampleOk}
        :{eloP1,ensembleP1:insight.ensembleP1??null,mlP1:insight.mlForecast?.p1??null,
          formP1:formLeanP1(insight.form1 as any,insight.form2 as any),sampleOk}):null;
      const side=view?.side??(ml?(ml.p1>=0.5?"team1":"team2"):ens?ens.side:lean?lean.side:null);
      const wanted=side==="team1"?m.team1_id:side==="team2"?m.team2_id:null;
      const q=quotes[m.id];
      const wantedQuote=wanted&&verifiedPolymarketMarket(q,m.id,now)?(wanted===m.team1_id?q.team1:q.team2):null;
      const gate=marketGate(wanted,Boolean(wantedQuote&&wantedQuote.decimalOdds>1),priceRead(m.id),m.scheduled_at,now);
      if(gate==="wait"){if(wanted&&!priceRead(m.id))waitedForPriceRead++;continue;}
      // p8: no Polymarket price for the chosen side = no pick (recorded as an abstention).
      const noOdd=gate==="abstain";
      const picked=noOdd?null:wanted;
      if(deferAbstention(wanted,m.scheduled_at,now))continue;
      // p10: "model unavailable" is not "model decided to abstain": wait for the missing input until T-1h.
      const missing=missingModelInputs(insight as any);
      if(abstentionWaits(picked,missing,m.scheduled_at,now))continue;
      // p11: like a p10 abstention, a lean waits (until T-1h) for any missing model input.
      if(picked&&lean&&leanWaits(lean,missing,m.scheduled_at,now,OPINION_ABSTAIN_DEFER_MS))continue;
      // An Elo-based pick waits (until T-1h at most) for the ensemble forecast
      // the agreement gate needs; the research job records it from T-24h.
      if(deferForEnsemble(picked&&!ml?view?.basis??null:null,insight.ensembleP1??null,m.scheduled_at,now))continue;
      const okQuote=picked&&verifiedPolymarketMarket(q,m.id,now)?q:null;
      const sideQuote=okQuote?(picked===m.team1_id?okQuote.team1:okQuote.team2):null;
      // Evidence of the side actually recorded (owner report 2026-11-15): when the assessment chose no side
      // itself (p11 lean, ML, ensemble), the same rubric graded for the picked side (`evidenceIfChosen`),
      // never the "Nenhuma equipe escolhida" grade. Audit only: never chooses a side, tier or gate.
      const pickedSide=picked===m.team1_id?"team1":picked===m.team2_id?"team2":null;
      const grade=pickedSide&&!view?.side?a.evidenceIfChosen?.[pickedSide]??a.evidenceGrade:a.evidenceGrade;
      rows.push({
        match_id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,picked_team_id:picked,
        kind:noOdd?a.kind:ml||ens||lean?"recorded_model":a.kind,basis:noOdd?"hypothesis":ml?"ml":ens?"ensemble":lean?"lean":view?.basis??null,
        evidence_level:grade?.level??0,
        summary:(noOdd?"7x Intelligence AI: sem odd na Polymarket para este jogo até 1 hora antes do início. O bot só registra palpite com odd real; este jogo fica sem palpite e fora do placar.":lean?leanSummary(lean):ens?"7x Intelligence AI: palpite do ensemble calibrado ("+ens.percent+"% para o time escolhido), registrado antes do jogo; os outros modelos se abstiveram. Não há garantia de vitória.":ml?"7x Intelligence AI: palpite do modelo de Machine Learning ("+String(Math.round(Math.max(ml.p1,1-ml.p1)*1000)/10).replace(".",",")+
          "% para o time escolhido), registrado antes do jogo. Não há garantia de vitória.":a.summary).slice(0,500),
        evidence:[...(noOdd?["SEM ODD: nenhum preço verificado da Polymarket para o lado indicado pelos modelos; palpite não registrado (regra p8)."]:[]),...(lean&&!noOdd?[leanEvidence(lean)]:[]),...(ens&&!noOdd?["PALPITE ENSEMBLE: ensemble-v1/elo-glicko-ctx com "+ens.percent+"% (previsão gravada antes do jogo; bot principal e ML se abstiveram)."]:[]),...(ml&&!noOdd?["PALPITE ML: "+ml.version+" com "+String(Math.round(Math.max(ml.p1,1-ml.p1)*1000)/10).replace(".",",")+"% (previsão gravada antes do jogo; o bot principal se absteve)."]:[]),
          ...(view?.evidence??[]),...(grade?.reasons??[])].slice(0,14),
        inputs:{
          policyVersion:PICK_POLICY_VERSION,
          // p10: which model inputs were missing when an abstention was recorded (empty = decided).
          ...(!picked?{unavailable:missing}:{}),
          // p8 gate, frozen for audit: the side the models had, never shown or counted as a pick.
          ...(noOdd?{marketGate:{reason:"no_polymarket_odd",side:wanted===m.team1_id?"team1":"team2",basis:ml?"ml":ens?"ensemble":lean?"lean":view?.basis??null}}:{}),
          form1:insight.form1,form2:insight.form2,h2h:insight.h2h,
          rank1:insight.rank1,rank2:insight.rank2,rankingDate:insight.rankingDate,
          probability1:ml?ml.p1:ens?ens.p1:lean?lean.p1:a.kind==="recorded_model"?a.probability1:null,oddsUsed:false,
          // p11 lean, frozen for audit: source model, tier, whether a % may be shown (R15) and the inputs.
          ...(lean&&!noOdd?{leanSource:lean.source,leanTier:tier,leanShowPercent:lean.showPercent,eloProbability1:eloP1,leanMissing:missing,
            ...(lean.formP1!==null?{formP1:lean.formP1}:{}),
            ...(lean.source==="ml"&&insight.mlForecast?{mlVersion:insight.mlForecast.version,mlRev:insight.mlForecast.rev??null,mlRecordedAt:insight.mlForecast.recordedAt}:{})}:{}),
          eloSource:a.kind==="recorded_model"?insight.eloSource??null:null,
          ...(ens?{ensembleVersion:"ensemble-v1/elo-glicko-ctx",eloProbability1:a.kind==="recorded_model"?a.probability1:null}:{}),
          ...(ml?{mlVersion:ml.version,mlRev:ml.rev??null,mlRecordedAt:ml.recordedAt,eloProbability1:a.kind==="recorded_model"?a.probability1:null}:{}),
          // Second model of the "Alta confiança" consensus, frozen for audit.
          consensusP1:typeof insight.consensusP1==="number"?insight.consensusP1:null,
          // Agreement gate input, frozen for audit.
          ensembleP1:typeof insight.ensembleP1==="number"?insight.ensembleP1:null,
          agreementGateRemoved:insight.agreementGate?.removed===true,
          coveragePct:insight.coverage?.coveragePct??null,
          coverageFactors:insight.coverage?.factors.map(f=>({id:f.id,status:f.status}))??[],
          // Red flags as of this recording (display/audit only; never chose the side).
          redFlags:insight.redFlags??null,
          // Pre-kickoff CLOB snapshot of the picked side, frozen with the
          // record for later audit. Reference only: no stake, no edge
          // (prices are not calibrated against the model).
          referenceQuote:okQuote&&sideQuote?{
            marketId:okQuote.marketId,eventId:okQuote.eventId,marketUrl:okQuote.marketUrl,
            side:picked===m.team1_id?"team1":"team2",
            token:picked===m.team1_id?okQuote.token1:okQuote.token2,
            bestAsk:sideQuote.ask,bestBid:sideQuote.bid,askSize:sideQuote.askSize,
            spread:picked===m.team1_id?okQuote.spread1:okQuote.spread2,
            capturedAt:okQuote.capturedAt,bookUpdatedAt:okQuote.bookUpdatedAt,
            tradeable:okQuote.tradeable,liquidity:okQuote.liquidity,
            link:"verifiedPolymarketMarket",edgeComputed:false,
          }:null,
          // fin-v1 (pre-registered 2026-11-14): is this already-chosen side ALSO a simulated financial entry at
          // the recording price? Frozen for audit and the prospective cohort; never changes the side, the pick
          // or the WinRate (odds never choose, R25). Abstentions have none.
          ...(okQuote&&sideQuote?{financial:withFinV2(financialEligibility({
            basis:ml?"ml":ens?"ensemble":lean?"lean":view?.basis??null,
            probability:pickedProbability(ml?ml.p1:ens?ens.p1:lean?lean.p1:a.kind==="recorded_model"?a.probability1:null,picked===m.team1_id),
            side:{ask:sideQuote.ask,bid:sideQuote.bid,askSize:sideQuote.askSize},
            other:picked===m.team1_id?okQuote.team2:okQuote.team1,
            marketVerified:true,marketStart:okQuote.gameStartTime,fixtureStart:m.scheduled_at,
          }))}:{}),
        },
        analysis_version:OPINION_ANALYSIS_VERSION,scheduled_at:m.scheduled_at,
        reference_odds:sideQuote&&sideQuote.decimalOdds>1?sideQuote.decimalOdds:null,
        reference_odds_source:sideQuote?"Polymarket CLOB (referência, não executável)":null,
        reference_odds_captured_at:sideQuote?okQuote.capturedAt:null,
      });
    }
    if(!rows.length)continue;
    const {data:inserted,error:insertError}=await db.from("pregame_opinions")
      .upsert(rows,{onConflict:"match_id",ignoreDuplicates:true}).select("id");
    if(insertError)throw insertError;
    recorded+=(inserted??[]).length;
    if((inserted??[]).length){
      // Bell notification for newly recorded Alta confiança / Elite picks.
      const {consensusElite}=await import("@/lib/engine/consensus");
      const strong=rows.filter((r:any)=>r.basis==="consensus"&&r.picked_team_id);
      if(strong.length){
        const {data:recent}=await db.from("pregame_opinions").select("match_id").in("id",(inserted??[]).map((x:any)=>x.id));
        const fresh=new Set((recent??[]).map((x:any)=>x.match_id));
        const ids=[...new Set(strong.flatMap((r:any)=>[r.team1_id,r.team2_id]))];
        const {data:tn}=await db.from("teams").select("id,name").in("id",ids);
        const nm=new Map((tn??[]).map((t:any)=>[t.id,t.name]));
        const {notifyStrongPicks}=await import("@/lib/strong-pick-notifications.server");
        await notifyStrongPicks(db,strong.filter((r:any)=>fresh.has(r.match_id)).map((r:any)=>{
          const p1=Number(r.inputs?.probability1),c1=Number(r.inputs?.consensusP1);
          const side=r.picked_team_id===r.team1_id;
          return {kind:consensusElite(p1,c1)?"elite" as const:"consensus" as const,matchId:r.match_id,
            team:String(nm.get(r.picked_team_id)??"Equipe"),opponent:String(nm.get(side?r.team2_id:r.team1_id)??"Equipe"),
            percent:Number.isFinite(p1)?Math.round((side?p1:1-p1)*1000)/10:null};
        }));
      }
    }
  }
  return {recorded,checked:fixtures.length,waitedForPriceRead};
}

/** A row-level refusal by `guard_pregame_opinion` (SQLSTATE 23514 check_violation). */
export function guardRefused(error:unknown):boolean{
  return !!error&&typeof error==="object"&&(error as {code?:unknown}).code==="23514";
}

/** Guard refusals seen by one settlement run (R20-R22: a refusal is never silent; the caller reports it). */
export type OpinionSettleStats={guardRefused:number};

/** Idempotent: pending rows only, outcome filled once (DB trigger enforces). */
export async function settlePregameOpinions(db:Db,stats?:OpinionSettleStats):Promise<number>{
  let settled=0;
  const cutoff=new Date().toISOString();
  for await(const open of pendingLedgerPages<any>(()=>db.from("pregame_opinions")
    .select("id,match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at")
    .eq("outcome","pending").lt("scheduled_at",cutoff),"scheduled_at",cutoff,300)){
    const {data:matches,error:matchError}=await db.from("matches")
      .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score")
      .in("id",[...new Set(open.map((o:any)=>o.match_id))]);
    if(matchError)throw matchError;
    const byId=new Map<string,any>((matches??[]).map((m:any)=>[m.id,m]));
    for(const o of open){
      const m=byId.get(o.match_id);
      if(!m)continue;
      const d=pickSettlementDecision({predicted_team_id:o.picked_team_id,
        scheduled_at:o.scheduled_at,created_at:o.recorded_at,
        team1_id:o.team1_id,team2_id:o.team2_id},m);
      if(d.action==="wait")continue;
      const patch=d.action==="void"?{outcome:"void",settled_at:new Date().toISOString()}:{
        outcome:d.winnerTeamId===o.picked_team_id?"won":"lost",
        winner_team_id:d.winnerTeamId,settled_at:new Date().toISOString(),
      };
      const {data:updated,error:updateError}=await updatePendingOpinion(db,o.id,patch,d.action==="void"?voidAudit(d.reason,m):null);
      // The DB guard (migration 0050) re-checks the decision against the fixture
      // row; a refusal (fixture changed since it was read) leaves the record
      // pending for the next run instead of aborting every other settlement. It is counted, never silent
      // (Caçador de Bugs 2026-11-17: the caller turns it into a sync issue, like the forecasts ledger).
      if(guardRefused(updateError)){if(stats)stats.guardRefused++;continue;}
      if(updateError)throw updateError;
      // A concurrent settlement may already have claimed this row.
      settled+=(updated??[]).length;
    }
  }
  settled+=await voidCancelledUpcomingOpinions(db,cutoff,stats);
  return settled;
}

/** An officially cancelled fixture voids its pick right away, even when the
 * planned kickoff is still ahead (PandaScore "canceled", e.g. a walkover with
 * no maps played). Only `cancelled` qualifies here: postponements and
 * reschedules keep waiting for kickoff, and no W/L is ever assigned. */
async function voidCancelledUpcomingOpinions(db:Db,cutoff:string,stats?:OpinionSettleStats):Promise<number>{
  const {data:open,error}=await db.from("pregame_opinions")
    .select("id,match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at")
    .eq("outcome","pending").gte("scheduled_at",cutoff)
    .order("scheduled_at",{ascending:true}).limit(1000);
  if(error)throw error;
  if(!open?.length)return 0;
  const {data:cancelled,error:matchError}=await db.from("matches")
    .select("id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score")
    .in("id",[...new Set(open.map((o:any)=>o.match_id))]).eq("status","cancelled");
  if(matchError)throw matchError;
  const byId=new Map<string,any>((cancelled??[]).map((m:any)=>[m.id,m]));
  let voided=0;
  for(const o of open){
    const m=byId.get(o.match_id);
    if(!m||m.status!=="cancelled")continue;
    const d=pickSettlementDecision({predicted_team_id:o.picked_team_id,
      scheduled_at:o.scheduled_at,created_at:o.recorded_at,
      team1_id:o.team1_id,team2_id:o.team2_id},m);
    if(d.action!=="void")continue;
    const {data:updated,error:updateError}=await updatePendingOpinion(db,o.id,
      {outcome:"void",settled_at:new Date().toISOString()},voidAudit(d.reason,m));
    if(guardRefused(updateError)){if(stats)stats.guardRefused++;continue;}
    if(updateError)throw updateError;
    voided+=(updated??[]).length;
  }
  return voided;
}

/** "Nova análise": versioned snapshot for every not-yet-started fixture in the
 * pick window, once per analysis version, plus a second snapshot (version
 * `ANALYSIS_T3H_VERSION`) for fixtures that start within 3h. Bounded per run
 * (T-3h first: it has the shorter window); never post-kickoff. */
export async function snapshotPregameAnalyses(db:Db,now=Date.now(),budget=60):Promise<number>{
  if(!Number.isInteger(budget)||budget<=0)return 0;
  let saved=0;
  for(const [version,windowMs] of [[ANALYSIS_T3H_VERSION,ANALYSIS_T3H_WINDOW_MS],[OPINION_ANALYSIS_VERSION,7*24*3600_000]] as const){
    if(saved>=budget)break;
    saved+=await snapshotVersion(db,now,budget-saved,version,windowMs);
  }
  return saved;
}

async function snapshotVersion(db:Db,now:number,budget:number,version:string,windowMs:number):Promise<number>{
  const todo:any[]=[];
  const start=new Date(now+60_000).toISOString();
  const end=new Date(now+windowMs).toISOString();
  // A fixed LIMIT 300 starved newer fixtures once the first 300 had
  // already been analyzed. Walk the complete window by (time, id),
  // skipping saved snapshots before applying the per-run write budget.
  // Keyset pagination also survives PostgREST server-side row caps.
  for await(const page of pendingLedgerPages<any>(()=>db.from("matches")
    .select("id,scheduled_at,team1_id,team2_id")
    .in("status",["upcoming","postponed"])
    .not("team1_id","is",null).not("team2_id","is",null)
    .gt("scheduled_at",start),"scheduled_at",end,300)){
    for(let i=0;i<page.length;i+=200){
      const slice=page.slice(i,i+200);
      const {data:done,error}=await db.from("pregame_analyses")
        .select("match_id")
        .eq("analysis_version",version)
        .in("match_id",slice.map((m:any)=>m.id));
      if(error)throw error;
      const seen=new Set((done??[]).map((x:any)=>x.match_id));
      for(const m of slice){
        if(!seen.has(m.id)&&m.team1_id!==m.team2_id)todo.push(m);
        if(todo.length>=budget)break;
      }
      if(todo.length>=budget)break;
    }
    if(todo.length>=budget)break;
  }
  if(!todo.length)return 0;
  const {computePregameInsights}=await import("@/lib/opinions/pregame-insights.server");
  let saved=0;
  for(let i=0;i<todo.length;i+=30){
    const slice=todo.slice(i,i+30);
    const {insights}=await computePregameInsights(db,{matchIds:slice.map((m:any)=>m.id),includeNews:false},now);
    const rows=slice.flatMap((m:any)=>{
      const x=insights[m.id];const a=x?.assessment;
      if(!x||!a||!x.coverage)return [];
      return [{match_id:m.id,analysis_version:version,scheduled_at:m.scheduled_at,
        picked_team_id:x.pickTeamId,kind:a.kind,evidence_level:a.evidenceGrade?.level??0,
        coverage_pct:x.coverage.coveragePct,coverage:x.coverage,summary:a.summary.slice(0,500)}];
    });
    if(!rows.length)continue;
    const {data:ins,error:e}=await db.from("pregame_analyses")
      .upsert(rows,{onConflict:"match_id,analysis_version",ignoreDuplicates:true}).select("id");
    if(e)throw e;
    saved+=(ins??[]).length;
  }
  return saved;
}
