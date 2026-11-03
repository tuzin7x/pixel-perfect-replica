/**
 * Pure Bot WinRate aggregation. Winrate = wins / (wins + losses); voids,
 * pending and abstentions never enter the denominator. Units/ROI only count
 * rows that really carried a stake (> 0) captured before kickoff.
 */
export const SERIES_FORMATS=["BO1","BO3","BO5"] as const;
export type SeriesFormat=typeof SERIES_FORMATS[number];
export type LedgerOutcome="pending"|"won"|"lost"|"void"|"abstained";
export type LedgerRow={outcome:string;format:string|null|undefined;
  stake?:number|null;profit?:number|null};
export type FormatSummary={
  format:SeriesFormat|"unknown";total:number;won:number;lost:number;voids:number;
  pending:number;abstained:number;resolved:number;winrate:number|null;
  priced:number;staked:number;units:number|null;roi:number|null;
};

export function normalizeFormat(v:string|null|undefined):SeriesFormat|"unknown"{
  const f=(v??"").toUpperCase();
  return (SERIES_FORMATS as readonly string[]).includes(f)?f as SeriesFormat:"unknown";
}

const finite=(v:unknown)=>typeof v==="number"&&Number.isFinite(v);

export function summarize(rows:LedgerRow[],format:FormatSummary["format"]):FormatSummary{
  const s:FormatSummary={format,total:0,won:0,lost:0,voids:0,pending:0,abstained:0,
    resolved:0,winrate:null,priced:0,staked:0,units:null,roi:null};
  let units=0;
  for(const r of rows){
    s.total++;
    if(r.outcome==="won")s.won++;
    else if(r.outcome==="lost")s.lost++;
    else if(r.outcome==="void")s.voids++;
    else if(r.outcome==="abstained")s.abstained++;
    else s.pending++;
    const stake=finite(r.stake)?r.stake!:0;
    if((r.outcome==="won"||r.outcome==="lost")&&stake>0&&finite(r.profit)){
      s.priced++;s.staked+=stake;units+=r.profit!;
    }
  }
  s.resolved=s.won+s.lost;
  s.winrate=s.resolved?s.won/s.resolved:null;
  if(s.priced){s.units=units;s.roi=s.staked>0?units/s.staked:null;}
  return s;
}

/** Global summary plus one per series format (always BO1, BO3, BO5). */
export function summarizeByFormat(rows:LedgerRow[]):{all:FormatSummary;formats:FormatSummary[]}{
  const groups=new Map<string,LedgerRow[]>();
  for(const r of rows){
    const f=normalizeFormat(r.format);
    groups.set(f,[...(groups.get(f)??[]),r]);
  }
  const formats=SERIES_FORMATS.map(f=>summarize(groups.get(f)??[],f));
  if(groups.has("unknown"))formats.push(summarize(groups.get("unknown")!,"unknown"));
  return {all:summarize(rows,"unknown"),formats};
}

/** Coverage: finished, eligible fixtures since the ledger started vs. those
 * that really had a pick recorded before kickoff. Never extrapolated. */
export function ledgerCoverage(eligibleIds:string[],pickedIds:Iterable<string>):
  {eligible:number;withPick:number;withoutPick:number;pct:number|null}{
  const picked=new Set(pickedIds);
  const eligible=new Set(eligibleIds);
  let withPick=0;
  for(const id of eligible)if(picked.has(id))withPick++;
  return {eligible:eligible.size,withPick,withoutPick:eligible.size-withPick,
    pct:eligible.size?withPick/eligible.size:null};
}
