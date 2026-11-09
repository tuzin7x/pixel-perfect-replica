import {displayMatchStatus,visibleOnMatchBoard} from "./match-status";
import {normalizedTeam} from "./polymarket/market-data";

/**
 * Pure board classification for the dashboard. Separates three different
 * things that used to be mixed: the provider SCHEDULE state, the actual LIVE
 * state (only from the provider) and the market state (Polymarket).
 * Never infers kickoff or live status from a clock or from an open market.
 */
export const STARTING_SOON_MS=20*60_000;
/** After kickoff without a live signal, keep "Aguardando início oficial". */
export const AWAITING_START_GRACE_MS=3*60*60_000;
/** A PandaScore reschedule is trusted only while the row was rechecked recently. */
export const RESCHEDULE_EVIDENCE_FRESH_MS=30*60_000;
/** Same series across PandaScore and Polymarket: kickoff tolerance. */
export const FIXTURE_TIME_TOLERANCE_MS=3*60*60_000;

export type ScheduleRow={
  status:string;scheduled_at:string|null;fetched_at?:string|null;
  live_updated_at:string|null;format?:string|null;
  team1_score?:number|null;team2_score?:number|null;
};

/**
 * - confirmed: upcoming with an official time.
 * - rescheduled: PandaScore flagged a change AND published the new time
 *   (normalizer keeps scheduled_at null for an unannounced delay) AND the
 *   row was rechecked by ID recently. Countdown uses that time.
 * - verifying: postponed with a time we can no longer vouch for (stale check).
 * - tbd: postponed without any announced time.
 */
export type ScheduleState="confirmed"|"rescheduled"|"verifying"|"tbd";

export function scheduleState(m:ScheduleRow,now:number):ScheduleState|null{
  const kickoff=m.scheduled_at?Date.parse(m.scheduled_at):NaN;
  if(m.status==="upcoming")return Number.isFinite(kickoff)?"confirmed":"tbd";
  if(m.status!=="postponed")return null;
  if(!Number.isFinite(kickoff))return "tbd";
  const checked=m.fetched_at?Date.parse(m.fetched_at):NaN;
  return Number.isFinite(checked)&&checked<=now+60_000&&
    now-checked<=RESCHEDULE_EVIDENCE_FRESH_MS?"rescheduled":"verifying";
}

/**
 * Pre-game market/roster jobs (odds ticks, kickoff snapshot, paper entry,
 * kickoff rosters): an upcoming fixture with an official time, or a
 * PandaScore-confirmed reschedule (`scheduleState` "rescheduled": postponed,
 * new time published, row rechecked recently). Never a row "em verificação".
 */
export function pregameMarketFixture(m:ScheduleRow,now:number):boolean{
  const s=scheduleState(m,now);
  return s==="confirmed"||s==="rescheduled";
}

/** How long after the planned kickoff a fixture keeps its pre-game pick. */
export const PREGAME_PICK_WINDOW_MS=8*3600_000;

/**
 * Whether a fixture keeps showing its PRE-GAME pick. The pick depends only on
 * evidence from before kickoff, so a reschedule, the wait for the official
 * start, a stale check ("em verificação") or a confirmed live state never
 * erase it. Finished/cancelled rows and rows without a kickoff never get one.
 */
export function pregamePickEligible(m:ScheduleRow,now:number):boolean{
  if(m.status!=="upcoming"&&m.status!=="live"&&m.status!=="postponed")return false;
  const kickoff=m.scheduled_at?Date.parse(m.scheduled_at):NaN;
  return Number.isFinite(kickoff)&&kickoff>=now-PREGAME_PICK_WINDOW_MS;
}

/** Status used for market matching/insights. Null = do not treat as a fixture. */
export function effectiveFixtureStatus(m:ScheduleRow,now:number):"upcoming"|"live"|null{
  if(m.status==="live")return displayMatchStatus(m,now)==="live"?"live":null;
  const s=scheduleState(m,now);
  return s==="confirmed"||s==="rescheduled"?"upcoming":null;
}

export type BoardBucket="live"|"soon"|"awaiting"|"upcoming"|"verifying"|"hidden";

export function kickoffBucket(kickoffMs:number,now:number):"soon"|"awaiting"|"upcoming"|"hidden"{
  if(!Number.isFinite(kickoffMs))return "hidden";
  const diff=kickoffMs-now;
  if(diff<=0)return -diff<=AWAITING_START_GRACE_MS?"awaiting":"hidden";
  return diff<=STARTING_SOON_MS?"soon":"upcoming";
}

export function boardBucket(m:ScheduleRow,now:number):BoardBucket{
  if(!visibleOnMatchBoard(m,now))return "hidden";
  if(displayMatchStatus(m,now)==="live")return "live";
  const s=scheduleState(m,now);
  if(s==="verifying"||s==="tbd")return "verifying";
  if(s===null)return "hidden";
  return kickoffBucket(Date.parse(m.scheduled_at!),now);
}

/** T-minus text. Null at/after zero: caller shows "Aguardando início oficial". */
export function formatCountdown(msLeft:number):string|null{
  if(!Number.isFinite(msLeft))return null;
  const total=Math.ceil(msLeft/1000);
  if(total<=0)return null;
  const h=Math.floor(total/3600),mm=Math.floor((total%3600)/60),ss=total%60;
  const p=(n:number)=>String(n).padStart(2,"0");
  return h>0?p(h)+":"+p(mm)+":"+p(ss):p(mm)+":"+p(ss);
}

const tournamentTokens=(name:string|null|undefined)=>new Set(
  (name??"").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
    .split(/[^a-z0-9]+/).filter(t=>t.length>=3&&!/^20\d\d$/.test(t)));

export type FixtureKey={team1:string;team2:string;kickoff:string|null;tournament?:string|null};

export function sameSeries(a:FixtureKey,b:FixtureKey,tolerance=FIXTURE_TIME_TOLERANCE_MS):boolean{
  const ta=Date.parse(a.kickoff??""),tb=Date.parse(b.kickoff??"");
  if(!Number.isFinite(ta)||!Number.isFinite(tb)||Math.abs(ta-tb)>tolerance)return false;
  const a1=normalizedTeam(a.team1),a2=normalizedTeam(a.team2);
  const b1=normalizedTeam(b.team1),b2=normalizedTeam(b.team2);
  if(!a1||!a2||!b1||!b2)return false;
  return (a1===b1&&a2===b2)||(a1===b2&&a2===b1);
}

function tournamentsOverlap(a?:string|null,b?:string|null):boolean{
  const x=tournamentTokens(a),y=tournamentTokens(b);
  if(!x.size||!y.size)return false;
  for(const t of x)if(y.has(t))return true;
  return false;
}

/**
 * True when a Polymarket catalog game is the same series as a local
 * fixture: normalized teams + tolerant kickoff, plus tournament overlap
 * (or a near-identical time when one side lacks a usable tournament name).
 * Used only to avoid duplicate cards; prices are never merged by this.
 */
export function duplicatesFixture(market:FixtureKey,fixtures:FixtureKey[]):boolean{
  return fixtures.some(f=>{
    if(!sameSeries(f,market))return false;
    if(tournamentsOverlap(f.tournament,market.tournament))return true;
    return Math.abs(Date.parse(f.kickoff!)-Date.parse(market.kickoff!))<=30*60_000;
  });
}

export type CatalogDedupeRow={
  scheduled_at:string|null;status?:string|null;
  team1?:{name:string|null}|null;team2?:{name:string|null}|null;
  tournament?:{name:string|null}|null;
};
/**
 * Keys a Polymarket-only game is deduplicated against: every open fixture on
 * the board AND every fixture the official source already finished/cancelled.
 * Without the closed ones, a market whose game is over kept showing as
 * "Só Polymarket · Aguardando início oficial" until the grace period expired.
 */
export function catalogDedupeKeys(open:CatalogDedupeRow[],closed:CatalogDedupeRow[]):FixtureKey[]{
  return [...open,...closed].filter(m=>!!m.scheduled_at).map(m=>({
    team1:m.team1?.name??"",team2:m.team2?.name??"",
    kickoff:m.scheduled_at,tournament:m.tournament?.name??null,
  }));
}
