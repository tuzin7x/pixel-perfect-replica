import { describe, expect, it } from "vitest";
import { normalizePandascoreMatches } from "./pandascore";

describe("PandaScore fixture adapter", () => {
  const at = "2026-11-02T00:00:00.000Z";
  it("normalizes an upcoming BO3 match", () => {
    const [m] = normalizePandascoreMatches([{
      id: 10, begin_at: "2026-11-02T21:00:00Z", number_of_games: 3,
      status: "not_started", tournament: { id: 22, name: "Final" },
      opponents: [{ opponent: { id: 1, name: "FURIA" } }, { opponent: { id: 2, name: "Vitality" } }],
    }], at);
    expect(m?.team1?.name).toBe("FURIA");
    expect(m?.format).toBe("BO3");
    expect(m?.scheduledAt).toBe("2026-11-02T21:00:00.000Z");
    expect(m?.status).toBe("upcoming");
  });
  it("extracts the IEM Beijing series name instead of using Group A as championship", () => {
    const [m] = normalizePandascoreMatches([{
      id: 100, number_of_games: 3,
      league: {id: 9, name: "IEM"},
      serie: {id: 33, full_name: "Beijing 2026"},
      tournament: {id: 22267, name: "Group A"},
    }], at);
    expect(m?.tournament).toEqual({externalId: "22267",name: "IEM Beijing 2026",tier: null});
    expect(m?.stage).toBe("Group A");
  });
  it("keeps the official PandaScore tier letter (tournament first, then serie) and drops unknown values", () => {
    const tierOf = (extra: Record<string, unknown>) => normalizePandascoreMatches([{
      id: 102, league: {id: 9, name: "IEM"}, serie: {id: 33, full_name: "IEM Beijing 2026"}, ...extra,
    }], at)[0]?.tournament?.tier;
    expect(tierOf({ tournament: {id: 1, name: "Playoffs", tier: "S"} })).toBe("s");
    expect(tierOf({ tournament: {id: 1, name: "Playoffs"}, serie: {id: 33, full_name: "IEM Beijing 2026", tier: "a"} })).toBe("a");
    expect(tierOf({ tournament: {id: 1, name: "Playoffs", tier: "unranked"} })).toBeNull();
    expect(tierOf({ tournament: {id: 1, name: "Playoffs", tier: 3} })).toBeNull();
  });
  it("reads LAN/online from the tournament's official `type` (matches have no is_lan field)", () => {
    // Shape of the tournament object embedded in the PandaScore match lists (REST 2.58.0+).
    const lanOf = (tournament: Record<string, unknown>, extra: Record<string, unknown> = {}) => normalizePandascoreMatches([{
      id: 103, number_of_games: 3, status: "not_started", scheduled_at: "2026-11-10T09:00:00Z",
      league: { id: 4854, name: "CCT Europe" }, serie: { id: 9, full_name: "Series #14 2026" },
      tournament: { id: 1, name: "Group A", tier: "c", region: "WEU", country: null, ...tournament }, ...extra,
    }], at)[0]?.isLan;
    expect(lanOf({ type: "online" })).toBe(false);
    expect(lanOf({ type: "offline" })).toBe(true);
    // Hybrid, unknown, missing or malformed: never guessed.
    expect(lanOf({ type: "online/offline" })).toBeNull();
    expect(lanOf({ type: null })).toBeNull();
    expect(lanOf({})).toBeNull();
    expect(lanOf({ type: "Offline" })).toBeNull();
    expect(lanOf({ type: true })).toBeNull();
    // A match-level flag is not a PandaScore field and is ignored.
    expect(lanOf({}, { is_lan: true })).toBeNull();
  });
  it("avoids duplicating the league when serie name is already complete", () => {
    const [m] = normalizePandascoreMatches([{
      id: 101, league: {id: 9,name: "IEM"}, serie: {id: 33,full_name: "IEM Beijing 2026"},
      tournament: {id: 22267,name: "Group A"},
    }], at);
    expect(m?.tournament?.name).toBe("IEM Beijing 2026");
  });
  it("does not persist placeholder 0:0 for a not-started match",()=>{
    const [match]=normalizePandascoreMatches([{
      id:120,status:"not_started",scheduled_at:"2026-11-02T21:00:00Z",
      opponents:[{opponent:{id:1,name:"Alpha"}},{opponent:{id:2,name:"Beta"}}],
      results:[{team_id:1,score:0},{team_id:2,score:0}],
    }],at);
    expect(match?.status).toBe("upcoming");
    expect(match?.team1Score).toBeNull();
    expect(match?.team2Score).toBeNull();
    expect(match?.scheduledAt).toBe("2026-11-02T21:00:00.000Z");
  });
  it("leaves a postponed match without a new playing time even when PandaScore retains the old time",()=>{
    const [match]=normalizePandascoreMatches([{
      id:121,status:"postponed",
      scheduled_at:"2026-11-02T18:00:00Z",
      original_scheduled_at:"2026-11-02T18:00:00Z",
      rescheduled:false,
      results:[{team_id:1,score:0},{team_id:2,score:0}],
      opponents:[{opponent:{id:1,name:"Alpha"}},{opponent:{id:2,name:"Beta"}}],
    }],at);
    expect(match?.status).toBe("postponed");
    expect(match?.scheduledAt).toBeNull();
    expect(match?.team1Score).toBeNull();
    expect(match?.team2Score).toBeNull();
  });
  it("uses the newly announced date and keeps an official reschedule visibly postponed",()=>{
    const [match]=normalizePandascoreMatches([{
      id:122,status:"not_started",rescheduled:true,
      begin_at:"2026-11-02T18:00:00Z",
      original_scheduled_at:"2026-11-02T18:00:00Z",
      scheduled_at:"2026-11-04T22:30:00Z",
    }],at);
    expect(match?.status).toBe("postponed");
    expect(match?.scheduledAt).toBe("2026-11-04T22:30:00.000Z");
  });
  it("does not treat a rescheduled flag with no changed date as an announced new time",()=>{
    const [match]=normalizePandascoreMatches([{
      id:123,status:"postponed",rescheduled:true,
      original_scheduled_at:"2026-11-02T18:00:00Z",
      scheduled_at:"2026-11-02T18:00:00Z",
    }],at);
    expect(match?.status).toBe("postponed");
    expect(match?.scheduledAt).toBeNull();
  });
  it("shows real live 0:0 only after PandaScore confirms running, and clears it on postponement",()=>{
    const base={
      id:124,begin_at:"2026-11-02T18:00:00Z",
      opponents:[{opponent:{id:1,name:"Alpha"}},{opponent:{id:2,name:"Beta"}}],
      results:[{team_id:1,score:0},{team_id:2,score:0}],
    };
    const [live]=normalizePandascoreMatches([{...base,status:"running"}],at);
    const [delayed]=normalizePandascoreMatches([{...base,status:"postponed"}],at);
    expect(live?.team1Score).toBe(0);
    expect(live?.team2Score).toBe(0);
    expect(delayed?.team1Score).toBeNull();
    expect(delayed?.team2Score).toBeNull();
  });
  it("retains finished historical results when only begin_at is available",()=>{
    const [game]=normalizePandascoreMatches([{
      id:9001,status:"finished",scheduled_at:null,begin_at:"2026-09-19T20:23:00Z",
      opponents:[{opponent:{id:1,name:"Spirit"}},{opponent:{id:2,name:"Vitality"}}],
      results:[{team_id:1,score:2},{team_id:2,score:1}],
    }],at);
    expect(game?.status).toBe("finished");
    expect(game?.scheduledAt).toBe("2026-09-19T20:23:00.000Z");
    expect(game?.team1Score).toBe(2);
    expect(game?.team2Score).toBe(1);
  });
  it("prefers actual begin_at over planned time for finished matches",()=>{
    const [game]=normalizePandascoreMatches([{
      id:9002,status:"finished",
      scheduled_at:"2026-09-19T19:00:00Z",
      begin_at:"2026-09-19T20:23:00Z",
      opponents:[{opponent:{id:1,name:"Spirit"}},{opponent:{id:2,name:"Vitality"}}],
      results:[{team_id:1,score:2},{team_id:2,score:0}],
    }],at);
    expect(game?.scheduledAt).toBe("2026-09-19T20:23:00.000Z");
    expect(game?.status).toBe("finished");
  });
  it("preserves scheduled_at when the finished match has no actual kickoff",()=>{
    const [game]=normalizePandascoreMatches([{
      id:9003,status:"finished",scheduled_at:"2026-09-19T19:00:00Z",
      begin_at:null,
    }],at);
    expect(game?.scheduledAt).toBe("2026-09-19T19:00:00.000Z");
  });
  it("never invents missing opponents", () => {
    const [m] = normalizePandascoreMatches([{ id: 10, number_of_games: 5, opponents: [] }], at);
    expect(m?.team1).toBeNull();
    expect(m?.format).toBe("BO5");
  });
  it("rejects incorrect payloads and skips rows without IDs", () => {
    expect(normalizePandascoreMatches([{ status: "running" }, { id: 33, status: "running" }], at)).toHaveLength(1);
    expect(() => normalizePandascoreMatches({}, at)).toThrow();
  });
});
