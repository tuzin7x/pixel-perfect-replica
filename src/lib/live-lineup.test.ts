import { describe, expect, it } from "vitest";
import { citoScoreboard } from "./cito-view";
import { confirmedLineupsFromScoreboard, orderLineupsForMatch } from "./live-lineup";

function scoreboard(left = 5, right = 5) {
  return citoScoreboard({
    teams: [
      { id: "legacy-id", name: "Legacy" },
      { id: "mongolz-id", name: "The MongolZ" },
    ],
    players: [
      ...Array.from({ length: left }, (_, i) => ({
        playerId: "legacy-" + i, nickname: "Legacy player " + i, teamId: "legacy-id",
      })),
      ...Array.from({ length: right }, (_, i) => ({
        playerId: "mongolz-" + i, nickname: "MongolZ player " + i, teamId: "mongolz-id",
      })),
    ],
  });
}

describe("live starters", () => {
  it("only confirms five distinct scoreboard participants on each side", () => {
    const lineups = confirmedLineupsFromScoreboard(scoreboard(), "2026-11-02T04:00:00Z");
    expect(lineups?.teams.map(t => t.players.length)).toEqual([5, 5]);
  });
  it("rejects team rosters containing a sixth or seventh participant", () => {
    expect(confirmedLineupsFromScoreboard(scoreboard(7, 6), "now")).toBeNull();
    expect(confirmedLineupsFromScoreboard(scoreboard(5, 4), "now")).toBeNull();
  });
  it("aligns opposite provider team orders", () => {
    const actual = confirmedLineupsFromScoreboard(scoreboard(), "now");
    const reversed = orderLineupsForMatch(actual, "The Mongolz", "Legacy");
    expect(reversed?.[0].teamName).toBe("The MongolZ");
    expect(reversed?.[1].teamName).toBe("Legacy");
  });
  it("won't use a different match's players", () => {
    const actual = confirmedLineupsFromScoreboard(scoreboard(), "now");
    expect(orderLineupsForMatch(actual, "Legacy", "Natus Vincere")).toBeNull();
  });
});
