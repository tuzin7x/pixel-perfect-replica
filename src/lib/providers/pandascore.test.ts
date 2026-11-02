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
