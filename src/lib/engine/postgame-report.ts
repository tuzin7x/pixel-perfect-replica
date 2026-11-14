/**
 * Post-game evaluation of already recorded pre-game picks. Pure and
 * deterministic: it reads the frozen opinion (evidence captured before
 * kickoff) plus the official final score. It never recomputes the pick with
 * later data, never edits the original record and never asserts causes.
 */
import {ledgerStateFromRow} from "../publication-state";
import {brierScore,logLoss,accuracy} from "./metrics";
import {normalizeFormat,summarize,SERIES_FORMATS,type FormatSummary} from "./ledger-summary";
import {snapshotTeam1Outcome} from "./forecast-integrity";

export const POSTGAME_VERSION="postgame-v1";
export const TARGET_WINRATE=0.65;
export const MIN_SAMPLE_FOR_TARGET=30;

/** Wilson score interval for k successes in n trials (95% by default). */
export function wilson(k:number,n:number,z=1.96):{low:number;high:number}|null{
  if(!Number.isInteger(n)||n<=0||k<0||k>n)return null;
  const p=k/n,z2=z*z,den=1+z2/n;
  const centre=(p+z2/(2*n))/den;
  const half=(z*Math.sqrt(p*(1-p)/n+z2/(4*n*n)))/den;
  return {low:Math.max(0,centre-half),high:Math.min(1,centre+half)};
}

export type TargetVerdict="insufficient"|"above"|"below"|"inconclusive";
export function targetVerdict(won:number,resolved:number,target=TARGET_WINRATE):TargetVerdict{
  if(resolved<MIN_SAMPLE_FOR_TARGET)return "insufficient";
  const ci=wilson(won,resolved);
  if(!ci)return "insufficient";
  if(ci.low>=target)return "above";
  if(ci.high<target)return "below";
  return "inconclusive";
}

export type OpinionRow={outcome:string;format:string|null;kind:string};
export type ForecastRow={p:number;outcome:0|1;format:string|null};
export type CalibrationBucket={from:number;to:number;count:number;meanPredicted:number|null;
  observedRate:number|null;ci:{low:number;high:number}|null};
export type ForecastMetrics={n:number;brier:number|null;logLoss:number|null;accuracy:number|null;
  calibration:CalibrationBucket[]};
export type FormatReport=FormatSummary&{ci:{low:number;high:number}|null;verdict:TargetVerdict;
  forecasts:ForecastMetrics};

const finiteOrNull=(v:number)=>Number.isFinite(v)?v:null;
export function forecastMetrics(rows:ForecastRow[],bins=5):ForecastMetrics{
  const valid=rows.filter(r=>Number.isFinite(r.p)&&r.p>=0&&r.p<=1&&(r.outcome===0||r.outcome===1));
  const calibration:CalibrationBucket[]=[];
  for(let i=0;i<bins;i++){
    const from=i/bins,to=(i+1)/bins;
    const inBin=valid.filter(x=>x.p>=from&&(i===bins-1?x.p<=to:x.p<to));
    const hits=inBin.reduce((s,x)=>s+x.outcome,0);
    calibration.push({from,to,count:inBin.length,
      meanPredicted:inBin.length?inBin.reduce((s,x)=>s+x.p,0)/inBin.length:null,
      observedRate:inBin.length?hits/inBin.length:null,ci:wilson(hits,inBin.length)});
  }
  return {n:valid.length,
    brier:valid.length?finiteOrNull(brierScore(valid)):null,
    logLoss:valid.length?finiteOrNull(logLoss(valid)):null,
    accuracy:valid.length?finiteOrNull(accuracy(valid)):null,calibration};
}

/** A resolved pre-game forecast as read from `predictions` with its fixture.
 * `snapshot_team1_id`/`snapshot_team2_id` are `inputs_snapshot->>team1Id` and
 * `->>team2Id`: the frozen pair the recorded probability refers to. */
export type ResolvedForecastRead={
  created_at:string;team1_win_prob:unknown;actual_winner_team_id:unknown;
  snapshot_team1_id?:unknown;snapshot_team2_id?:unknown;
  match?:{format?:string|null;scheduled_at?:string|null}|null;
};
/** Forecast rows of the post-game report: only records saved before the
 * planned kickoff with a known side. The outcome is the result of the
 * SNAPSHOT's team 1, never of the fixture's current slot 1 (the provider
 * swaps the same two teams; reading slot 1 inverted those rows). A winner
 * outside the frozen pair is excluded and counted, never guessed. */
export function resolvedForecastRows(rows:ResolvedForecastRead[]):{forecasts:ForecastRow[];excluded:number}{
  let excluded=0;
  const forecasts=rows.flatMap((p):ForecastRow[]=>{
    const m=p.match;
    const p1=Number(p.team1_win_prob);
    const outcome=snapshotTeam1Outcome({team1Id:p.snapshot_team1_id,team2Id:p.snapshot_team2_id},p.actual_winner_team_id);
    if(!m||!m.scheduled_at||!(Date.parse(p.created_at)<Date.parse(m.scheduled_at))||!Number.isFinite(p1)||outcome===null){
      excluded++;return [];
    }
    return [{p:p1,outcome,format:m.format??null}];
  });
  return {forecasts,excluded};
}

/** Global + BO1/BO3/BO5 report. Abstentions are shown, never in denominators. */
export function postgameReport(opinions:OpinionRow[],forecasts:ForecastRow[]):{
  all:FormatReport;formats:FormatReport[];
}{
  const build=(o:OpinionRow[],f:ForecastRow[],format:FormatSummary["format"]):FormatReport=>{
    const s=summarize(o.map(r=>({outcome:r.outcome,format:r.format})),format);
    return {...s,ci:wilson(s.won,s.resolved),verdict:targetVerdict(s.won,s.resolved),
      forecasts:forecastMetrics(f)};
  };
  const formats=SERIES_FORMATS.map(fm=>build(
    opinions.filter(o=>normalizeFormat(o.format)===fm),
    forecasts.filter(f=>normalizeFormat(f.format)===fm),fm));
  return {all:build(opinions,forecasts,"unknown"),formats};
}

const INPUT_LABEL:Record<string,string>={ml:"ML",ensemble:"ensemble",elo:"Elo"};

export type ReviewInput={
  outcome:string;pickedTeamId:string|null;team1Id:string;team2Id:string;
  team1Name:string;team2Name:string;kind:string;evidenceLevel:number;
  evidence:unknown;inputs:unknown;recordedAt:string;scheduledAt:string;
  team1Score:number|null;team2Score:number|null;
  /** Official fixture status; an abstention only counts as reviewed once finished. */
  matchStatus?:string|null;
};
export type OpinionReview={
  version:string;verdict:"hit"|"miss"|"void"|"abstained";
  headline:string;preGameEvidence:string[];gaps:string[];caution:string;
  /** True for an abstention whose fixture has no official final score yet:
   * it is not a resolved review and must not suggest a result. */
  awaitingResult:boolean;
};

/** Review for a SETTLED opinion only (won/lost/void/abstained). Returns null
 * while pending or when the stored record is internally inconsistent. */
export function reviewOpinion(x:ReviewInput):OpinionReview|null{
  if(!["won","lost","void","abstained"].includes(x.outcome))return null;
  if(!(Date.parse(x.recordedAt)<=Date.parse(x.scheduledAt)))return null;
  const evidence=Array.isArray(x.evidence)?x.evidence.filter((e):e is string=>typeof e==="string").slice(0,6):[];
  const inputs=x.inputs&&typeof x.inputs==="object"?x.inputs as Record<string,unknown>:{};
  const picked=x.pickedTeamId===x.team1Id?x.team1Name:x.pickedTeamId===x.team2Id?x.team2Name:null;
  const hasScore=Number.isInteger(x.team1Score)&&Number.isInteger(x.team2Score);
  const officialFinal=hasScore&&(x.matchStatus===undefined||x.matchStatus==="finished");
  const score=hasScore?x.team1Name+" "+x.team1Score+"–"+x.team2Score+" "+x.team2Name:"ainda não confirmado";
  const gaps:string[]=[];
  if(typeof inputs.probability1!=="number")
    gaps.push("Sem probabilidade calibrada: Brier e log loss não se aplicam a este palpite.");
  if(x.evidenceLevel<=1)gaps.push("Evidência pré-jogo baixa (leitura mínima).");
  gaps.push("Sem escalação datada, veto de mapas ou estatísticas FACEIT vinculadas a esta série.");
  const caution="Avaliação feita só com o que estava gravado antes do início e o placar oficial; não indica causa do resultado.";
  const base={version:POSTGAME_VERSION,preGameEvidence:evidence,gaps,caution,awaitingResult:false};
  if(x.outcome==="abstained"){
    // The cause recorded with the row (review of audit Z4, R29): no verified odd, a model unavailable,
    // or no side passing the limits. Never "falta de dado" for a row whose models had a side, and never
    // "não é falta de dados" either: an Elo missing for a short history IS a lack of team data (review 2026-11-14).
    const st=ledgerStateFromRow({picked_team_id:null,outcome:"pending",inputs:x.inputs},false);
    const cause=st?.kind==="abstained"?st.cause:"decided";
    const why=cause==="no_polymarket_odd"
      ?"Sem palpite registrado antes do jogo: sem odd verificada na Polymarket até 1 h antes (o bot só registra palpite com odd real)."
      :cause==="unavailable"
      ?"Sem palpite registrado antes do jogo: modelo indisponível até 1 h antes ("+(st?.kind==="abstained"?st.unavailable.map(n=>INPUT_LABEL[n]??n).join(", "):"")+")."
      :cause==="unrecorded"
      ?"Sem palpite registrado antes do jogo; o registro, anterior à política p10, não guarda o motivo da abstenção."
      :"Sem lado escolhido antes do jogo: nenhum lado passou os limites do palpite.";
    return officialFinal?{...base,verdict:"abstained",headline:why+" Placar oficial: "+score+"."}:
      {...base,verdict:"abstained",awaitingResult:true,headline:why+" O jogo ainda não tem placar oficial."};
  }
  if(x.outcome==="void")return {...base,verdict:"void",
    headline:"Anulado: jogo cancelado, adversário trocado ou horário alterado de verdade. Nenhum acerto ou erro atribuído."};
  if(!picked)return null;
  return {...base,verdict:x.outcome==="won"?"hit":"miss",
    headline:(x.outcome==="won"?"Acerto: ":"Erro: ")+"palpite em "+picked+" registrado antes do início. Resultado oficial "+score+"."};
}
