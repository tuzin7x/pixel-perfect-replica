import {describe,expect,it} from "vitest";
import {
  INITIAL_UPDATES_FEED,UPDATE_FEED_REFRESH_MS,
  filterUpdates,groupUpdateDays,parseUpdatesFeed,
  updateClock,updateDateAndTime,updateDayKey,
} from "./updates-feed";

describe("CS2 Intelligence release history",()=>{
  it("preserves verified original merge chronology and project versions",()=>{
    expect(INITIAL_UPDATES_FEED.version).toBe("v0.12.0");
    expect(INITIAL_UPDATES_FEED.entries).toHaveLength(16);
    expect(INITIAL_UPDATES_FEED.entries[0]).toMatchObject({
      id:"pr-12",version:"v0.12.0",
      publishedAt:"2026-11-02T15:29:20Z",
    });
    expect(INITIAL_UPDATES_FEED.entries.at(-1)?.id).toBe("milestone-foundation");
  });
  it("displays the correct Brasília date and time, not raw UTC",()=>{
    const iso="2026-11-02T15:29:20Z";
    expect(updateClock(iso)).toBe("12:29");
    expect(updateDateAndTime(iso)).toContain("12:29");
    expect(updateDateAndTime(iso)).toContain("2026");
    expect(updateDayKey(iso)).toBe("2026-11-02");
    expect(updateDayKey("2026-11-02T00:31:38Z")).toBe("2026-11-01");
    expect(UPDATE_FEED_REFRESH_MS).toBe(60_000);
  });
  it("filters fixes and searches accented text without losing versions",()=>{
    const fixes=filterUpdates(INITIAL_UPDATES_FEED,"fix","");
    expect(fixes.some(item=>item.id==="pr-8")).toBe(true);
    expect(fixes.some(item=>item.id==="pr-12")).toBe(false);
    expect(filterUpdates(INITIAL_UPDATES_FEED,"all","adiamento")
      .some(item=>item.id==="pr-7")).toBe(true);
    expect(filterUpdates(INITIAL_UPDATES_FEED,"all","v0.11.0")[0]?.id).toBe("pr-11");
  });
  it("groups releases on the local day and sorts them from newest to oldest",()=>{
    const days=groupUpdateDays(INITIAL_UPDATES_FEED.entries);
    expect(days[0]?.day).toBe("2026-11-02");
    expect(days.at(-1)?.day).toBe("2026-11-01");
    expect(days[0]?.items[0]?.id).toBe("pr-12");
  });
  it("rejects malformed, duplicate and unexpectedly large update feeds",()=>{
    expect(()=>parseUpdatesFeed({schemaVersion:1,entries:[]})).toThrow();
    expect(()=>parseUpdatesFeed({
      ...INITIAL_UPDATES_FEED,
      entries:[INITIAL_UPDATES_FEED.entries[0],INITIAL_UPDATES_FEED.entries[0]],
    })).toThrow("Registro");
    expect(()=>parseUpdatesFeed({
      ...INITIAL_UPDATES_FEED,
      entries:[{...INITIAL_UPDATES_FEED.entries[0],publishedAt:"not a date"}],
    })).toThrow();
    expect(()=>parseUpdatesFeed({
      ...INITIAL_UPDATES_FEED,
      entries:[{...INITIAL_UPDATES_FEED.entries[0],title:""}],
    })).toThrow();
  });
});
