import { describe, expect, it } from "vitest";
import { baselineOf, formOf, parseMatchStats, parsePlayerHistory, teamCollapses } from "./player-form";

const hist = (kr: number, adr: number, n = 10) => ({ items: Array.from({ length: n }, () => ({ stats: { Kills: String(kr * 24), Deaths: "18", ADR: String(adr), "K/R Ratio": String(kr), Rounds: "24" } })) });
const player = (id: string, kills: number, adr: number, rounds = 24) => ({ player_id: id, nickname: id, player_stats: { Kills: String(kills), Deaths: "18", ADR: String(adr), "K/R Ratio": String(kills / rounds), Rounds: String(rounds) } });

describe("player form (FACEIT)", () => {
  it("builds each player's normal from his last matches", () => {
    const b = baselineOf(parsePlayerHistory(hist(0.8, 85)));
    expect(b).toMatchObject({ n: 10, kr: 0.8, adr: 85 });
    expect(parsePlayerHistory(null)).toEqual([]);
  });
  it("rates a map line against the normal; few past maps = no base", () => {
    const b = baselineOf(parsePlayerHistory(hist(0.8, 85)));
    expect(formOf({ kills: 8, deaths: 20, adr: 40, kr: 0.33, rounds: 24 }, b).level).toBe("muito_abaixo");
    expect(formOf({ kills: 14, deaths: 18, adr: 62, kr: 0.58, rounds: 24 }, b).level).toBe("abaixo");
    expect(formOf({ kills: 19, deaths: 18, adr: 84, kr: 0.79, rounds: 24 }, b).level).toBe("normal");
    expect(formOf({ kills: 30, deaths: 10, adr: 130, kr: 1.25, rounds: 24 }, b).level).toBe("acima");
    expect(formOf({ kills: 8, deaths: 20, adr: 40, kr: 0.33, rounds: 24 }, baselineOf(parsePlayerHistory(hist(0.8, 85, 5)))).level).toBe("sem_base");
  });
  it("flags a team with 2+ players far below on the same map", () => {
    const maps = parseMatchStats({ rounds: [{ round_stats: { Map: "de_mirage", Score: "4 / 13" }, teams: [
      { players: [player("a1", 6, 35), player("a2", 7, 38), player("a3", 18, 80)] },
      { players: [player("b1", 25, 110)] },
    ] }] });
    expect(maps[0]).toMatchObject({ map: "mirage", score: "4 / 13" });
    const bases = new Map(["a1", "a2", "a3", "b1"].map((id) => [id, baselineOf(parsePlayerHistory(hist(0.8, 85)))]));
    expect(teamCollapses(maps, bases)).toEqual([{ map: "mirage", team: 0, players: ["a1", "a2"] }]);
  });
});
