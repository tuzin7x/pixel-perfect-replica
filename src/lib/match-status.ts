/**
 * Do not claim a game is live indefinitely. Stored "live" is only a verified
 * signal while the data source has confirmed it recently; an expired signal
 * means UNKNOWN, not FINISHED. Only an actual source result closes a match.
 */
export const LIVE_STATUS_FRESH_MS = 35 * 60 * 1000;

export type MatchStatusInput = {
  status:string;
  live_updated_at:string|null;
};
export type DisplayStatus = "live"|"unconfirmed"|"upcoming"|"finished"|"cancelled"|"postponed"|string;

export function displayMatchStatus(
  match:MatchStatusInput,now:number=Date.now(),
):DisplayStatus {
  if(match.status!=="live")return match.status;
  const last=match.live_updated_at?Date.parse(match.live_updated_at):NaN;
  return Number.isFinite(last) && last<=now+60_000 && now-last<=LIVE_STATUS_FRESH_MS
    ? "live" : "unconfirmed";
}
