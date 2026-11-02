/**
 * Do not claim a game is live indefinitely. Stored "live" is only a verified
 * signal while the data source has confirmed it recently; an expired signal
 * means UNKNOWN, not FINISHED. Only an actual source result closes a match.
 */
export const LIVE_STATUS_FRESH_MS = 20 * 60 * 1000;
const UPCOMING_START_GRACE_MS = 6 * 60 * 60 * 1000;
const MAX_VISIBLE_LIVE_AGE_MS = 12 * 60 * 60 * 1000;

export type MatchStatusInput = {
  status:string;
  live_updated_at:string|null;
  format?:string|null;
  team1_score?:number|null;
  team2_score?:number|null;
};
export type DisplayStatus = "live"|"unconfirmed"|"upcoming"|"finished"|"cancelled"|"postponed"|string;

export function displayMatchStatus(
  match:MatchStatusInput,now:number=Date.now(),
):DisplayStatus {
  if(match.status==="live" && seriesHasWinner(match))return "finished";
  if(match.status!=="live")return match.status;
  const last=match.live_updated_at?Date.parse(match.live_updated_at):NaN;
  return Number.isFinite(last) && last<=now+60_000 && now-last<=LIVE_STATUS_FRESH_MS
    ? "live" : "unconfirmed";
}


/**
 * The dashboard is a live/upcoming board, not a queue of unresolved matches.
 * Expired "live" and long-overdue upcoming fixtures disappear from ALL main
 * board sections, including favorites. We do NOT mark them "finished" without
 * a confirmed result; the cron reconciles the actual outcome separately.
 */
export function seriesHasWinner(match:{
  format?:string|null;
  team1_score?:number|null;
  team2_score?:number|null;
}):boolean {
  const format=(match.format??"").toUpperCase();
  const bo=/^BO(1|3|5)$/.exec(format);
  if(!bo)return false;
  const winsNeeded=Math.floor(Number(bo[1])/2)+1;
  const left=match.team1_score,right=match.team2_score;
  return (typeof left==="number" && Number.isInteger(left) && left>=winsNeeded)
    || (typeof right==="number" && Number.isInteger(right) && right>=winsNeeded);
}

export function visibleOnMatchBoard(
  match:MatchStatusInput & {
    scheduled_at:string|null; format?:string|null;
    team1_score?:number|null; team2_score?:number|null;
  },now:number=Date.now(),
):boolean {
  const status=displayMatchStatus(match,now);
  if(seriesHasWinner(match))return false; // Confirmed winner in BO1/BO3/BO5, even if provider status lags.
  if(status==="finished" || status==="cancelled" || status==="unconfirmed")
    return false;
  const scheduled=match.scheduled_at?Date.parse(match.scheduled_at):NaN;
  if(status==="live") {
    return !Number.isFinite(scheduled)||now-scheduled<=MAX_VISIBLE_LIVE_AGE_MS;
  }
  if(status==="upcoming" && Number.isFinite(scheduled) &&
      now-scheduled>UPCOMING_START_GRACE_MS) return false;
  return status==="live" || status==="upcoming" || status==="postponed";
}


/** Only a confirmed started/finished series may show a numeric scoreboard. */
export function matchSeriesScore(match:MatchStatusInput,now:number=Date.now()):string {
  const status=displayMatchStatus(match,now);
  if(status!=="live" && status!=="finished")return "VS";
  const left=match.team1_score,right=match.team2_score;
  if(typeof left!=="number" || !Number.isInteger(left) || left<0 ||
     typeof right!=="number" || !Number.isInteger(right) || right<0) return "VS";
  return left+" : "+right;
}
