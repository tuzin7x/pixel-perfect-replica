import { describe,expect,it } from "vitest";
import { citoSummary,citoMaps,citoScoreboard,citoPlayers,citoVeto,sameMatchTeams } from "./cito-view";

describe("CitoAPI documented response shapes",()=>{
  it("shows series scores separately from rounds on the current map",()=>{
    const result=citoSummary({
      matchId:"cs2-match-2400046",team1Name:"LAG",team2Name:"NuTorious",
      teams:{team1Id:"cs2-team-11955",team2Id:"cs2-team-12973"},
      score:{team1:2,team2:1},currentMapScore:{team1:9,team2:6},
      currentMap:"de_ancient",currentRound:16,
    });
    expect(result.score1).toBe(2);
    expect(result.mapScore1).toBe(9);
    expect(result.round).toBe(16);
    expect(result.map).toBe("de_ancient");
  });
  it("reads named round winner team, side and missing-round warnings",()=>{
    const maps=citoMaps({mapRounds:[{
      mapNumber:2,mapName:"Anubis",status:"live",team1Score:11,team2Score:9,
      complete:false,missingRounds:[3],rounds:[
        {round:1,winnerSide:"T",winnerTeamId:"cs2-team-11955",winnerTeamName:"LAG",winReason:"ct_killed"},
        {round:2,winnerSide:"CT",winnerTeamId:null,winReason:null},
      ],
    }]});
    expect(maps).toHaveLength(1);
    expect(maps[0]?.rounds[0]?.winnerTeam).toBe("LAG");
    expect(maps[0]?.missing).toEqual([3]);
    expect(maps[0]?.rounds[1]?.winnerTeamId).toBeNull();
    expect(maps[0]?.complete).toBe(false);
  });
  it("displays live scoreboard money, player rating and KAST without guessing",()=>{
    const board=citoScoreboard({
      game:{map:"de_ancient",round:16,score:{ct:6,t:9},bomb:{state:"planted"}},
      teams:[{id:"cs2-team-11955",name:"LAG",mapScore:9,money:1100,playersAlive:1}],
      players:[{id:"cs2-player-15176",nickname:"cryptic",teamId:"cs2-team-11955",
        kills:18,deaths:9,assists:2,adr:104,kast:1,rating:1.45,money:50,alive:false}],
    });
    expect(board.ctScore).toBe(6);
    expect(board.teams[0]?.money).toBe(1100);
    expect(board.players[0]?.rating).toBe(1.45);
    expect(board.players[0]?.kast).toBe(1);
    expect(board.players[0]?.alive).toBe(false);
    expect(citoPlayers({players:[{nick:"No KAST"}]})[0]?.kast).toBeNull();
  });
  it("shows veto bans, picks and decider in order",()=>{
    const veto=citoVeto({vetoStatus:"complete",vetoOrder:[
      {order:2,action:"pick",mapName:"ancient",teamName:"9INE"},
      {order:1,action:"ban",mapName:"mirage",teamName:"Betclic"},
    ]});
    expect(veto.steps.map(s=>s.action)).toEqual(["ban","pick"]);
    expect(veto.steps[0]?.team).toBe("Betclic");
  });
  it("never matches different opponents just because one team name matches",()=>{
    expect(sameMatchTeams("Legacy","The MongolZ","the mongolz","LEGACY")).toBe(true);
    expect(sameMatchTeams("Legacy","The MongolZ","Legacy","Natus Vincere")).toBe(false);
  });
});
