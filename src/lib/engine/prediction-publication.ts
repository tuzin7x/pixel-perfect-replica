export type FixtureRecord = { id:string;status:string;scheduledAt:string|null };
export type ForecastCandidate = { matchId:string;sufficientData:boolean };
export function selectUpcoming<T extends ForecastCandidate>(
  candidates:readonly T[], fixtures:readonly FixtureRecord[],
  existing:ReadonlySet<string>, now:number, maxCount=24
):T[] {
  const found = new Map(fixtures.map(m=>[m.id,m]));
  if (!Number.isFinite(now)||!Number.isInteger(maxCount)||maxCount<=0||maxCount>500)return [];
  return candidates.filter(p=>{
    const m=found.get(p.matchId);
    if (!m||!p.sufficientData||existing.has(p.matchId)||m.status!=="upcoming")return false;
    const t=Date.parse(m.scheduledAt??"");
    return Number.isFinite(t)&&t>now+60000&&t<=now+345600000;
  }).sort((a,b)=>Date.parse(found.get(a.matchId)!.scheduledAt!)-
    Date.parse(found.get(b.matchId)!.scheduledAt!)||a.matchId.localeCompare(b.matchId))
    .slice(0,maxCount);
}
