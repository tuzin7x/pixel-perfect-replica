import {describe,expect,it} from "vitest";
import {normalizePandascoreMatches} from "./pandascore";
import {selectRangeFromPandascorePage,archiveBoundaryAfterPage} from "./history-2026";
import {CS2_ARCHIVE_START,CS2_ARCHIVE_END,nextCs2ArchivePage} from "./history-cs2";

const at="2026-11-04T00:00:00.000Z";
const match=(id:number,date:string|null)=>({
  id,status:"finished",begin_at:date,scheduled_at:date,
  opponents:[{opponent:{id:id*2,name:"Team "+id}},{opponent:{id:id*2+1,name:"Other "+id}}],
  results:[{team_id:id*2,score:2},{team_id:id*2+1,score:0}],
});

describe("CS2-era archive window",()=>{
  it("keeps 2023-09-27 onward, including 2026 (re-import fills the tournament tier)",()=>{
    const raw=[match(1,"2026-10-01T00:00:00Z"),match(2,"2025-12-31T23:59:59Z"),
      match(3,"2024-06-01T12:00:00Z"),match(4,"2023-09-27T00:00:00Z"),match(5,"2023-09-26T23:59:59Z")];
    const sel=selectRangeFromPandascorePage(raw,normalizePandascoreMatches(raw,at),CS2_ARCHIVE_START,CS2_ARCHIVE_END);
    expect(sel.matches.map(m=>m.externalId)).toEqual(["1","2","3","4"]);
    expect(sel.reachedStart).toBe(true);
  });
  it("only pages older than the CS2 release count toward the boundary",()=>{
    const recent=Array.from({length:100},(_,i)=>match(i+1,"2024-03-01T10:00:00Z"));
    const r=selectRangeFromPandascorePage(recent,normalizePandascoreMatches(recent,at),CS2_ARCHIVE_START,CS2_ARCHIVE_END);
    expect(archiveBoundaryAfterPage(2,r,recent.length)).toEqual({olderOnlyPages:0,complete:false});
    const old=Array.from({length:100},(_,i)=>match(i+1,"2023-01-01T10:00:00Z"));
    const o=selectRangeFromPandascorePage(old,normalizePandascoreMatches(old,at),CS2_ARCHIVE_START,CS2_ARCHIVE_END);
    expect(archiveBoundaryAfterPage(2,o,old.length)).toEqual({olderOnlyPages:3,complete:true});
  });
});

describe("nextCs2ArchivePage",()=>{
  it("starts at page 1, follows its own cursor and stops for good at the boundary",()=>{
    expect(nextCs2ArchivePage(null)).toBe(1);
    expect(nextCs2ArchivePage({details:{historyPage:60}})).toBe(61);
    expect(nextCs2ArchivePage({details:{historyPage:300,historyExhausted:true,historyBoundaryConfirmed:true}})).toBeNull();
  });
});
