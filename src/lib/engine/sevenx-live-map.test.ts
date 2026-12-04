import { describe, expect, it } from "vitest";
import { sevenxLiveMap } from "./sevenx-live-map";

const fixture: Parameters<typeof sevenxLiveMap>[0] = {
  a: 5, b: 5, round: 11, teams: ["A", "B"], players: [], events: [], bomb: false,
};
const roster = (team: string, side: string, alive: number, kills = 7, deaths = 7) => Array.from({ length: 5 },
  (_, i) => ({ team, side, alive: i < alive, hp: i < alive ? 100 : 0, kills, deaths }));

describe("7x live map", () => {
  it("starts neutral, favors the scoreboard leader and removes finished maps", () => {
    expect(sevenxLiveMap(fixture)?.chance).toBeCloseTo(.5, 10);
    expect(sevenxLiveMap({ ...fixture, a: 9, b: 5 })!.chance).toBeGreaterThan(.75);
    expect(sevenxLiveMap({ ...fixture, a: 13 })).toBeNull();
    expect(sevenxLiveMap({ ...fixture, a: 12, b: 12, round: 25 })?.chance).toBeCloseTo(.5, 10);
  });

  it("responds to lives, damage, kills and deaths in the current snapshot", () => {
    const players = [...roster("A", "CT", 5), ...roster("B", "TR", 2)];
    const strong = [...roster("A", "CT", 5, 12, 5), ...roster("B", "TR", 2, 4, 10)];
    const chance = sevenxLiveMap({ ...fixture, players })!;
    expect(chance.alive).toEqual([5, 2]);
    expect(chance.chance).toBeGreaterThan(.5);
    expect(sevenxLiveMap({ ...fixture, players: strong })!.chance).toBeGreaterThan(chance.chance);
    expect(sevenxLiveMap({ ...fixture, round: 10, players })?.alive).toBeNull();
  });

  it("projects the side swap only with an observed side and evidence from round winners", () => {
    const events = [1, 2, 3, 4, 5].map(round_number => ({
      kind: "round", round_number, official: true, actor: "TR",
    }));
    const players = [...roster("A", "CT", 5), ...roster("B", "TR", 5)];
    const before = sevenxLiveMap({ ...fixture, events, players })!;
    expect(before.nextSide).toBe("TR");
    expect(before.remainingOnSide).toBe(2);
    expect(before.nextSideEdge).toBe(1);
    expect(sevenxLiveMap({ ...fixture, events })?.nextSide).toBeUndefined();
    expect(sevenxLiveMap({ ...fixture, a: 6, b: 6, round: 13, players })?.nextSide).toBeUndefined();
  });
});
