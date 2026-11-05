import type {NormalizedMatch} from "./types";

/** Inclusive year start, exclusive next-year start. All timestamps are UTC. */
export const HISTORY_2026_START = Date.parse("2026-01-01T00:00:00.000Z");
export const HISTORY_2027_START = Date.parse("2027-01-01T00:00:00.000Z");
export const HISTORY_2026_PAGE_SIZE = 100;
export const HISTORY_2026_PAGES_PER_BATCH = 2;

export type Year2026Selection = {
  matches: NormalizedMatch[];
  reachedStart: boolean;
  missingDate: number;
  examined: number;
  oldest: string|null;
};

function isObject(v:unknown):v is Record<string,unknown> {
  return v!==null&&typeof v==="object"&&!Array.isArray(v);
}
function timestamp(value:unknown):number|null {
  if(typeof value!=="string"||!value.trim())return null;
  const t=Date.parse(value);
  return Number.isFinite(t)?t:null;
}
/**
 * PandaScore sorts the /past endpoint by -begin_at, but can omit
 * scheduled_at. Keep only matches whose kickoff belongs to 2026,
 * regardless of tournament or team tier. Missing-date results cannot
 * be assigned to a calendar year and are never silently assumed 2026.
 */
export function select2026FromPandascorePage(raw:unknown,normalized:NormalizedMatch[]):Year2026Selection{
  return selectRangeFromPandascorePage(raw,normalized,HISTORY_2026_START,HISTORY_2027_START);
}

/** Same rules for any [start, end) UTC window (e.g. the CS2-era archive). */
export function selectRangeFromPandascorePage(raw:unknown,normalized:NormalizedMatch[],
  start:number,end:number):Year2026Selection{
  if(!Array.isArray(raw))throw new Error("Página histórica PandaScore inválida.");
  const mapped=new Map(normalized.map(m=>[m.externalId,m]));
  const matches:NormalizedMatch[]=[];
  let reachedStart=false,missingDate=0,oldestMs:number|null=null;
  for(const entry of raw) {
    if(!isObject(entry))continue;
    const ms=timestamp(entry.begin_at)??timestamp(entry.scheduled_at);
    if(ms===null){missingDate++;continue;}
    if(oldestMs===null||ms<oldestMs)oldestMs=ms;
    if(ms<start){reachedStart=true;continue;}
    if(ms>=end)continue;
    const id=typeof entry.id==="string"||typeof entry.id==="number"
      ?String(entry.id):null;
    const match=id?mapped.get(id):null;
    if(match?.status==="finished")matches.push(match);
  }
  return {
    matches,reachedStart,missingDate,examined:raw.length,
    oldest:oldestMs===null?null:new Date(oldestMs).toISOString(),
  };
}

/**
 * PandaScore pages can intermingle 2026 and much older fixtures even when
 * sort=-begin_at is requested. Do not stop after just one out-of-year page.
 * Persist a streak across batches; three full old-year pages provide a
 * conservative, bounded confirmation of the archive boundary.
 */
export function archiveBoundaryAfterPage(
  priorStreak:number,selection:Year2026Selection,rawCount:number,
):{olderOnlyPages:number;complete:boolean}{
  const olderOnlyPages=selection.reachedStart&&selection.matches.length===0
    ?Math.max(0,priorStreak)+1:0;
  return {olderOnlyPages,
    complete:rawCount<HISTORY_2026_PAGE_SIZE||olderOnlyPages>=3};
}

/**
 * Historical archive uses a separate checkpoint from daily background jobs.
 * Never reset to the beginning once all 2026 pages have been reached.
 * The cursor denotes the last fully persisted API page, not the next.
 */
export function next2026ArchivePage(last:{details?:unknown}|null|undefined):number|null{
  if(!isObject(last?.details))return 1;
  const details=last.details;
  if(details.historyExhausted===true){
    // Recheck legacy page-1 archives that stopped on one older outlier
    // despite a FULL response. A second page confirms the boundary.
    if(details.historyPage===1&&details.historySourceRows===100&&
      details.historyBoundaryConfirmed!==true)return 2;
    return null;
  }
  const page=details.historyPage;
  if(typeof page!=="number"||!Number.isSafeInteger(page)||page<1)return 1;
  if(page>=20000)throw new Error("Limite de segurança da paginação de 2026 atingido.");
  return page+1;
}
