import {describe,expect,it} from "vitest";
import {
  BOT_BANKROLL_UNITS,BOT_MAX_STAKE_UNITS,
  calculateBotMetrics,selectBotStrategies,settleVirtualPick,virtualStake,quoteTimestampValid,
  type StrategyInput,type BotLedgerItem,
} from "./bot-winrate";
const now=Date.parse("2026-11-02T12:00:00Z");
const base:StrategyInput={
  matchId:"m1",kickoffAt:"2026-11-03T19:00:00Z",
  team1Id:"team-a",team2Id:"team-b",team1Name:"A",team2Name:"B",
  team1Probability:.78,modelVersion:"logit-elo-form-v1",
  trainingGames:400,backtestSamples:150,
  team1Games:31,team2Games:29,holdoutCount:70,holdoutBrier:.19,
  vrs:{publishedOn:"2026-10-20",team1Position:30,team2Position:4},
};
const quote={decimalOdds:1.7,source:"Licensed Provider",
  capturedAt:"2026-11-02T11:58:00Z",licensed:true};

describe("single CS2 Intelligence AI bot",()=>{
  it("registers one prediction only, never three filters",()=>{
    const picks=selectBotStrategies(base,now);
    expect(picks.map(x=>x.mode)).toEqual(["ai"]);
    expect(picks[0]?.teamId).toBe("team-a");
    expect(picks[0]?.modelProbability).toBeCloseTo(.78);
  });
  it("does not fabricate a prediction after kickoff or with insufficient history",()=>{
    expect(selectBotStrategies(base,Date.parse(base.kickoffAt))).toEqual([]);
    expect(selectBotStrategies({...base,trainingGames:25},now)).toEqual([]);
    expect(selectBotStrategies({...base,team1Games:2},now)).toEqual([]);
  });
  it("requires independent signal rather than a forced 50/50 choice",()=>{
    expect(selectBotStrategies({...base,team1Probability:.5},now)).toEqual([]);
    expect(selectBotStrategies({...base,team1Probability:.58},now)[0]?.mode).toBe("ai");
  });
  it("abstains when historical Elo has no independently validated temporal holdout",()=>{
    expect(selectBotStrategies({...base,modelVersion:"elo-series-v1",
      holdoutCount:null,holdoutBrier:null},now)).toEqual([]);
    expect(selectBotStrategies({...base,holdoutCount:39},now)).toEqual([]);
    expect(selectBotStrategies({...base,holdoutBrier:.26},now)).toEqual([]);
    // A real qualified long-shot is not rejected based on its market odds.
    expect(selectBotStrategies({...base,marketUnderdogTeamId:"team-a"},now)[0]?.teamId)
      .toBe("team-a");
  });
  it("never changes picks based on odds, underdog or ranking",()=>{
    const a=selectBotStrategies({...base,marketUnderdogTeamId:"team-b"},now);
    const b=selectBotStrategies({...base,marketUnderdogTeamId:"team-a",
      vrs:{publishedOn:"2026-11-01",team1Position:1,team2Position:200}},now);
    expect(a.map(p=>p.teamId)).toEqual(b.map(p=>p.teamId));
  });
});
describe("recorded source time",()=>{
  it("accepts earlier snapshots only within fifteen minutes",()=>{
    const time="2026-11-02T12:00:00Z";
    expect(quoteTimestampValid("2026-11-02T11:58:00Z",time)).toBe(true);
    expect(quoteTimestampValid("2026-11-02T12:01:00Z",time)).toBe(false);
    expect(quoteTimestampValid("2026-11-02T11:30:00Z",time)).toBe(false);
    expect(quoteTimestampValid("invalid",time)).toBe(false);
  });
});
describe("strict paper trading, never invented market odds",()=>{
  const fundamentals={modelProbability:.78,modelVersion:"logit-elo-form-v1",
    holdoutCount:70,holdoutBrier:.19,
    kickoffAt:base.kickoffAt,recordedAt:"2026-11-02T12:00:00Z"};
  it("requires a licensed, timestamped available quote and learned model",()=>{
    expect(virtualStake({...fundamentals,quote:null}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote:{...quote,licensed:false}}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote:{...quote,capturedAt:"2026-11-02T12:02:00Z"}}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote:{...quote,capturedAt:"2026-11-02T11:10:00Z"}}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote,
      modelVersion:"elo-series-v1"}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote,holdoutCount:5}).units).toBe(0);
  });
  it("calculates EV and clamps virtual stakes to 2u",()=>{
    expect(virtualStake({...fundamentals,quote:{...quote,decimalOdds:1.7}}).units).toBe(2);
    expect(virtualStake({...fundamentals,quote:{...quote,decimalOdds:1.3}}).units).toBe(0);
    expect(virtualStake({...fundamentals,quote:{...quote,decimalOdds:1.4}}).units).toBe(.5);
    expect(BOT_MAX_STAKE_UNITS).toBe(2);
  });
  it("settles wins/losses/voids without unit accounting when stake is zero",()=>{
    expect(settleVirtualPick("a","a",2.4,1.5)).toEqual({status:"won",profitUnits:2.1});
    expect(settleVirtualPick("a","b",2.4,1.5)).toEqual({status:"lost",profitUnits:-1.5});
    expect(settleVirtualPick("a","a",null,0)).toEqual({status:"won",profitUnits:0});
    expect(settleVirtualPick("a",null,null,0,true)).toEqual({status:"void",profitUnits:0});
    expect(settleVirtualPick("a",null,null,0)).toEqual({status:"pending",profitUnits:0});
    expect(()=>settleVirtualPick("a","a",null,1)).toThrow();
  });
  it("measures winrate separately from ROI, with transparent drawdown",()=>{
    const rows:BotLedgerItem[]=[
      {id:"1",mode:"sniper",createdAt:"2026-10-01T00:00:00Z",
        settledAt:"2026-10-02T00:00:00Z",status:"won",stakeUnits:1,
        oddsDecimal:1.2,profitUnits:.2},
      {id:"2",mode:"sniper",createdAt:"2026-10-02T00:00:00Z",
        settledAt:"2026-10-03T00:00:00Z",status:"won",stakeUnits:1,
        oddsDecimal:1.2,profitUnits:.2},
      {id:"3",mode:"sniper",createdAt:"2026-10-03T00:00:00Z",
        settledAt:"2026-10-04T00:00:00Z",status:"lost",stakeUnits:1,
        oddsDecimal:1.8,profitUnits:-1},
      {id:"4",mode:"sniper",createdAt:"2026-10-04T00:00:00Z",
        settledAt:null,status:"pending",stakeUnits:0,oddsDecimal:null,profitUnits:null},
    ];
    const m=calculateBotMetrics(rows);
    expect(m.winrate).toBeCloseTo(2/3);
    expect(m.netUnits).toBe(-.6);
    expect(m.roi).toBeCloseTo(-.2);
    expect(m.maxDrawdownUnits).toBe(1);
    expect(m.pending).toBe(1);
    expect(m.bankrollUnits).toBeCloseTo(BOT_BANKROLL_UNITS-.6);
  });
});
