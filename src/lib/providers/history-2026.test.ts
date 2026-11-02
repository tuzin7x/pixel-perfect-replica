import {describe,expect,it} from "vitest";
import {normalizePandascoreMatches} from "./pandascore";
import {next2026ArchivePage,select2026FromPandascorePage,
  HISTORY_2026_PAGES_PER_BATCH,HISTORY_2026_PAGE_SIZE,archiveBoundaryAfterPage} from "./history-2026";

const at="2026-11-02T16:00:00.000Z";
const match=(id:number,date:string|null,status="finished")=>({
  id,status,begin_at:date,scheduled_at:date,
  opponents:[{opponent:{id:id*2,name:"Team "+id}},
    {opponent:{id:id*2+1,name:"Other "+id}}],
  results:[{team_id:id*2,score:2},{team_id:id*2+1,score:1}],
});

describe("2026 full CS2 archive",()=>{
  it("keeps every 2026 result, including different tournament tiers and team IDs",()=>{
    const raw=[match(1,"2026-11-02T12:00:00Z"),
      match(2,"2026-06-01T09:00:00Z"),
      match(3,"2026-01-01T00:00:00Z"),
      match(4,"2025-12-31T23:59:59Z")];
    const selected=select2026FromPandascorePage(raw,normalizePandascoreMatches(raw,at));
    expect(selected.matches.map(m=>m.externalId)).toEqual(["1","2","3"]);
    expect(selected.reachedStart).toBe(true);
    expect(selected.missingDate).toBe(0);
    expect(selected.examined).toBe(4);
    expect(selected.oldest).toBe("2025-12-31T23:59:59.000Z");
  });
  it("does not silently assign undated or future matches to 2026",()=>{
    const raw=[match(1,null),match(2,"2027-01-01T00:00:00Z"),
      match(3,"2026-04-08T10:00:00Z","cancelled")];
    const selected=select2026FromPandascorePage(raw,normalizePandascoreMatches(raw,at));
    expect(selected.matches).toHaveLength(0);
    expect(selected.missingDate).toBe(1);
    expect(selected.reachedStart).toBe(false);
  });
  it("uses the actual kickoff if the scheduled timestamp is absent",()=>{
    const raw=[{...match(1,"2026-03-05T12:00:00Z"),scheduled_at:null}];
    const selected=select2026FromPandascorePage(raw,normalizePandascoreMatches(raw,at));
    expect(selected.matches[0]?.scheduledAt).toBe("2026-03-05T12:00:00.000Z");
  });
  it("tracks a completely separate cursor, without restarting after completion",()=>{
    expect(next2026ArchivePage(null)).toBe(1);
    expect(next2026ArchivePage({details:{historyPage:1,historyExhausted:false}})).toBe(2);
    expect(next2026ArchivePage({details:{historyPage:321,historyExhausted:false}})).toBe(322);
    expect(next2026ArchivePage({details:{historyPage:322,historyExhausted:true}})).toBeNull();
    // A full first page mixing 2026 and earlier years must not silently
    // terminate a historical import without checking page two.
    expect(next2026ArchivePage({details:{
      historyPage:1,historyExhausted:true,historySourceRows:100,
    }})).toBe(2);
    expect(next2026ArchivePage({details:{
      historyPage:1,historyExhausted:true,historySourceRows:100,
      historyBoundaryConfirmed:true,
    }})).toBeNull();
    expect(next2026ArchivePage({details:{historyPage:"4"}})).toBe(1);
    expect(HISTORY_2026_PAGES_PER_BATCH).toBe(2);
    expect(HISTORY_2026_PAGE_SIZE).toBe(100);
  });
  it("continues despite mixed-date pages and requires three older-only full pages",()=>{
    const mixed=[match(1,"2026-09-01T12:00:00Z"),match(2,"2021-01-01T12:00:00Z")];
    const old=[match(3,"2025-09-01T12:00:00Z")];
    const newer=select2026FromPandascorePage(mixed,normalizePandascoreMatches(mixed,at));
    const older=select2026FromPandascorePage(old,normalizePandascoreMatches(old,at));
    expect(archiveBoundaryAfterPage(2,newer,100)).toEqual({olderOnlyPages:0,complete:false});
    expect(archiveBoundaryAfterPage(0,older,100)).toEqual({olderOnlyPages:1,complete:false});
    expect(archiveBoundaryAfterPage(1,older,100)).toEqual({olderOnlyPages:2,complete:false});
    expect(archiveBoundaryAfterPage(2,older,100)).toEqual({olderOnlyPages:3,complete:true});
    expect(archiveBoundaryAfterPage(0,older,20).complete).toBe(true);
  });
});
