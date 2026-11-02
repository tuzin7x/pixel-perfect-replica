/** Point-in-time and provenance checks for optional external CS2 features.
 * A scrape, FACEIT snapshot, or Awpy demo imported after kickoff is NEVER
 * admissible in a retroactive training sample for that fixture. Team matching
 * must have been explicitly verified before the point-in-time cutoff.
 */
export type HistoricalObservation={
  teamId:string;source:"faceit"|"awpy";
  metric:"win_rate"|"adr";
  value:number;
  observedAt:string;availableAt:string;
  verifiedAt:string|null;
  sampleSize:number;
};
export type DatedTeamFeatures={
  faceitWinRate:number|null;
  awpyAdr:number|null;
  hasFaceit:boolean;hasAwpy:boolean;
  observations:number;
};
export const FEATURE_EMBARGO_MS=24*60*60_000;
const valueAllowed=(x:HistoricalObservation)=>
  Number.isFinite(x.value)&&x.value>=0&&
  (x.metric==="win_rate"?x.value<=1:x.value<=1000)&&
  Number.isInteger(x.sampleSize)&&x.sampleSize>=3;
export function asOfTeamFeatures(
  observations:HistoricalObservation[],teamId:string,
  fixtureAt:string,embargoMs=FEATURE_EMBARGO_MS,
):DatedTeamFeatures{
  const kickoff=Date.parse(fixtureAt);
  if(!Number.isFinite(kickoff)||!teamId)
    return {faceitWinRate:null,awpyAdr:null,hasFaceit:false,hasAwpy:false,observations:0};
  const cutoff=kickoff-embargoMs;
  const admissible=observations.filter(x=>{
    const available=Date.parse(x.availableAt),at=Date.parse(x.observedAt);
    const verified=x.verifiedAt?Date.parse(x.verifiedAt):NaN;
    return x.teamId===teamId&&Number.isFinite(available)&&
      Number.isFinite(at)&&Number.isFinite(verified)&&
      at<=available&&available<=cutoff&&verified<=cutoff&&valueAllowed(x);
  }).sort((a,b)=>Date.parse(b.availableAt)-Date.parse(a.availableAt));
  const faceit=admissible.find(x=>x.source==="faceit"&&x.metric==="win_rate");
  const awpy=admissible.find(x=>x.source==="awpy"&&x.metric==="adr");
  return {faceitWinRate:faceit?.value??null,awpyAdr:awpy?.value??null,
    hasFaceit:Boolean(faceit),hasAwpy:Boolean(awpy),
    observations:admissible.length};
}
export function externalDiff(
  team1:DatedTeamFeatures,team2:DatedTeamFeatures,
):{faceit:number;awpy:number;bothVerified:boolean}{
  const faceit=team1.faceitWinRate!==null&&team2.faceitWinRate!==null?
    team1.faceitWinRate-team2.faceitWinRate:0;
  const awpy=team1.awpyAdr!==null&&team2.awpyAdr!==null?
    Math.max(-1,Math.min(1,(team1.awpyAdr-team2.awpyAdr)/100)):0;
  return {faceit,awpy,bothVerified:
    (team1.hasFaceit&&team2.hasFaceit)||(team1.hasAwpy&&team2.hasAwpy)};
}
