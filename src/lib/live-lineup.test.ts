import { describe, expect, it } from "vitest";
import { citoScoreboard } from "./cito-view";
import { confirmedLineupsFromScoreboard, enrichConfirmedLineups, orderLineupsForMatch } from "./live-lineup";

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
  it("uses exact team-scoped photo identities and never adds bench players",()=>{
    const live=confirmedLineupsFromScoreboard(scoreboard(),"now")!;
    const url="https://api.citoapi.com/api/v1/public/images/cs2/logos/example.webp";
    const withPhotos=enrichConfirmedLineups(live,[
      {id:"legacy-0",teamId:"legacy-id",nickname:"Legacy player 0",imageUrl:url},
      {id:"legacy-1",teamId:"mongolz-id",nickname:"Legacy player 1",imageUrl:url},
      {id:"legacy-6",teamId:"legacy-id",nickname:"Bench player",imageUrl:url},
    ]);
    expect(withPhotos.teams[0].players).toHaveLength(5);
    expect(withPhotos.teams[0].players[0]?.imageUrl).toBe(url);
    expect(withPhotos.teams[0].players[1]?.imageUrl).toBeNull();
    expect(withPhotos.teams[1].players).toHaveLength(5);
    expect(withPhotos.teams[1].players.every(p=>p.imageUrl===null)).toBe(true);
  });
  it("won't use a different match's players", () => {
    const actual = confirmedLineupsFromScoreboard(scoreboard(), "now");
    expect(orderLineupsForMatch(actual, "Legacy", "Natus Vincere")).toBeNull();
  });
});
