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
  it("avoids duplicating the league when serie name is already complete", () => {
    const [m] = normalizePandascoreMatches([{
      id: 101, league: {id: 9,name: "IEM"}, serie: {id: 33,full_name: "IEM Beijing 2026"},
      tournament: {id: 22267,name: "Group A"},
    }], at);
    expect(m?.tournament?.name).toBe("IEM Beijing 2026");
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
