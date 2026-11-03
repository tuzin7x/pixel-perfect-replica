import {describe,expect,it} from "vitest";
import {
  boardBucket,duplicatesFixture,effectiveFixtureStatus,formatCountdown,
  kickoffBucket,scheduleState,STARTING_SOON_MS,RESCHEDULE_EVIDENCE_FRESH_MS,
} from "./schedule-board";
import {dayKey} from "./format";

// Generic fixtures modelled on two real IEM cases (BO3, 02:00 UTC = 23:00 Brasília).
const now=Date.parse("2026-11-03T01:40:00Z");
const kickoff="2026-11-03T02:00:00Z";
const base={live_updated_at:null,format:"BO3",team1_score:null,team2_score:null};
const iso=(ms:number)=>new Date(ms).toISOString();

describe("schedule state vs provider evidence",()=>{
  it("treats a fresh PandaScore reschedule with a published time as countdown-eligible",()=>{
    const row={...base,status:"postponed",scheduled_at:kickoff,fetched_at:iso(now-5*60_000)};
    expect(scheduleState(row,now)).toBe("rescheduled");
    expect(effectiveFixtureStatus(row,now)).toBe("upcoming");
    expect(boardBucket(row,now)).toBe("soon");
  });
  it("does not trust a postponed time once the ID check is stale",()=>{
    const row={...base,status:"postponed",scheduled_at:kickoff,
      fetched_at:iso(now-RESCHEDULE_EVIDENCE_FRESH_MS-1)};
    expect(scheduleState(row,now)).toBe("verifying");
    expect(effectiveFixtureStatus(row,now)).toBeNull();
    expect(boardBucket(row,now)).toBe("verifying");
  });
  it("keeps a postponement without announced time as 'a confirmar'",()=>{
    const row={...base,status:"postponed",scheduled_at:null,fetched_at:iso(now)};
    expect(scheduleState(row,now)).toBe("tbd");
    expect(boardBucket(row,now)).toBe("verifying");
  });
  it("never marks live from the clock, only from a fresh provider signal",()=>{
    const past={...base,status:"upcoming",scheduled_at:iso(now-60_000),fetched_at:iso(now)};
    expect(boardBucket(past,now)).toBe("awaiting");
    const live={...past,status:"live",live_updated_at:iso(now-30_000)};
    expect(boardBucket(live,now)).toBe("live");
    const finished={...past,status:"finished",team1_score:2,team2_score:1};
    expect(boardBucket(finished,now)).toBe("hidden");
  });
});

describe("20-minute window boundaries",()=>{
  const k=Date.parse(kickoff);
  it("20:00 exactly is starting soon; 20:01 is not",()=>{
    expect(kickoffBucket(k,k-STARTING_SOON_MS)).toBe("soon");
    expect(kickoffBucket(k,k-STARTING_SOON_MS-1000)).toBe("upcoming");
  });
  it("00:00 switches to awaiting official start",()=>{
    expect(kickoffBucket(k,k-1)).toBe("soon");
    expect(kickoffBucket(k,k)).toBe("awaiting");
    expect(formatCountdown(0)).toBeNull();
  });
  it("formats T-minus as MM:SS and HH:MM:SS",()=>{
    expect(formatCountdown(STARTING_SOON_MS)).toBe("20:00");
    expect(formatCountdown(1)).toBe("00:01");
    expect(formatCountdown(3600_000+61_000)).toBe("01:01:01");
  });
  it("is independent of the Brazil/UTC day change",()=>{
    // 23:50 in São Paulo on Nov 2 is already Nov 3 in UTC.
    const at=Date.parse("2026-11-03T02:50:00Z");
    const start=Date.parse("2026-11-03T03:05:00Z");
    expect(dayKey(new Date(at),"America/Sao_Paulo")).toBe("2026-11-02");
    expect(dayKey(new Date(start),"America/Sao_Paulo")).toBe("2026-11-03");
    expect(kickoffBucket(start,at)).toBe("soon");
  });
});

describe("PandaScore x Polymarket deduplication",()=>{
  const fixtures=[
    {team1:"Aurora Gaming",team2:"G2",kickoff,tournament:"IEM Beijing 2026"},
    {team1:"Liquid",team2:"PARIVISION",kickoff,tournament:"IEM Beijing 2026"},
  ];
  it("merges aliases, reversed sides and tolerant times",()=>{
    expect(duplicatesFixture({team1:"G2 Esports",team2:"Aurora",
      kickoff:"2026-11-03T02:10:00Z",tournament:"IEM Beijing"},fixtures)).toBe(true);
    expect(duplicatesFixture({team1:"Team Liquid",team2:"PARIVISION",
      kickoff:"2026-11-03T03:30:00Z",tournament:"Intel Extreme Masters Beijing"},fixtures)).toBe(true);
  });
  it("keeps a Gamma-only market without local fixture as its own card",()=>{
    expect(duplicatesFixture({team1:"Aurora",team2:"G2",
      kickoff:"2026-11-04T02:00:00Z",tournament:"IEM Beijing"},fixtures)).toBe(false);
    expect(duplicatesFixture({team1:"MOUZ",team2:"Vitality",kickoff,tournament:"IEM"},fixtures)).toBe(false);
    // A postponed fixture with no time cannot absorb a market.
    expect(duplicatesFixture({team1:"Aurora",team2:"G2",kickoff,tournament:"IEM"},
      [{team1:"Aurora Gaming",team2:"G2",kickoff:null,tournament:"IEM Beijing 2026"}])).toBe(false);
  });
  it("needs tournament overlap when times differ by more than 30 minutes",()=>{
    expect(duplicatesFixture({team1:"Aurora",team2:"G2",
      kickoff:"2026-11-03T03:00:00Z",tournament:"Other Cup"},fixtures)).toBe(false);
  });
});
