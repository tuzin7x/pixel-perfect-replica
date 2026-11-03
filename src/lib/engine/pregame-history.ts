import type {HistoricResult} from "./pregame";

export const PREGAME_HISTORY_FROM="2026-01-01T00:00:00.000Z";

/**
 * A fixture can be considered historical only after the provider marks it
 * finished. A game that merely passed its planned kickoff is not evidence.
 * Never count a result from the future or before the 2026 archive boundary.
 */
export function verifiedPregameResults(rows:HistoricResult[],now:number):HistoricResult[]{
  const unique=new Map<string,HistoricResult>();
  const from=Date.parse(PREGAME_HISTORY_FROM);
  for(const row of rows){
    const when=row.scheduledAt?Date.parse(row.scheduledAt):NaN;
    if(row.status!=="finished"||!Number.isFinite(when)||
      when<from||when>=now ||
      !row.team1Id||!row.team2Id||row.team1Id===row.team2Id||
      !Number.isInteger(row.team1Score)||!Number.isInteger(row.team2Score)||
      row.team1Score!<0||row.team2Score!<0||row.team1Score===row.team2Score)continue;
    if(!unique.has(row.id))unique.set(row.id,row);
  }
  return [...unique.values()].sort((a,b)=>
    Date.parse(b.scheduledAt!)-Date.parse(a.scheduledAt!));
}

/** Use small, repeatable ID groups to target relevant teams on the DB. */
export function teamIdChunks(teamIds:string[],size=8):string[][]{
  const unique=[...new Set(teamIds.filter(id=>id.length>0))].sort();
  const chunks:string[][]=[];
  for(let i=0;i<unique.length;i+=size)chunks.push(unique.slice(i,i+size));
  return chunks;
}

/** Pre-kickoff embargo shared by every pregame dossier: only results that
 * started before BOTH now and kickoff-24h may inform the pick. A result
 * imported later (or a game played after kickoff) can never leak in. */
export const PREGAME_EMBARGO_MS=24*3600_000;
export function historyBeforeKickoff(history:HistoricResult[],kickoff:number,now:number):HistoricResult[]{
  const cutoff=Math.min(now,kickoff-PREGAME_EMBARGO_MS);
  return history.filter(h=>{
    const when=h.scheduledAt?Date.parse(h.scheduledAt):NaN;
    return Number.isFinite(when)&&when<cutoff;
  });
}
