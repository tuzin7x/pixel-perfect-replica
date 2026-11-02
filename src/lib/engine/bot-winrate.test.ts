import {describe,expect,it} from "vitest";
import {
  BOT_BANKROLL_UNITS,BOT_MAX_STAKE_UNITS,
  calculateBotMetrics,selectBotStrategies,settleVirtualPick,virtualStake,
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

describe("three independent selectors",()=>{
  it("allows Sniper, Analyst and ranked underdog to pick the same team without changing its probability",()=>{
    const picks=selectBotStrategies(base,now);
    expect(picks.map(x=>x.mode)).toEqual(["sniper","analyst","underdog"]);
    expect(new Set(picks.map(x=>x.teamId))).toEqual(new Set(["team-a"]));
    expect(picks.every(x=>x.modelProbability===.78)).toBe(true);
  });
  it("refuses pregame recommendations after kickoff or with weak samples",()=>{
    expect(selectBotStrategies(base,Date.parse(base.kickoffAt))).toEqual([]);
    expect(selectBotStrategies({...base,trainingGames:25},now)).toEqual([]);
    expect(selectBotStrategies({...base,team1Games:2},now)).toEqual([]);
  });
  it("Sniper can use a validated Elo baseline with historical series evidence",()=>{
    const picks=selectBotStrategies({...base,modelVersion:"elo-series-v1",holdoutCount:null,holdoutBrier:null},now);
    expect(picks.map(x=>x.mode)).toEqual(["sniper","analyst","underdog"]);
    expect(picks.every(x=>x.reason.startsWith("ESSE É MEU PALPITE"))).toBe(true);
  });
  it("Analyst publishes a modest evidence-led lean, never a fabricated 50/50 winner",()=>{
    const a=selectBotStrategies({...base,team1Probability:.54,vrs:null},now);
    expect(a.map(x=>x.mode)).toEqual(["analyst"]);
    expect(a[0]?.modelProbability).toBeCloseTo(.54);
    const balanced=selectBotStrategies({...base,team1Probability:.5},now);
    expect(balanced).toEqual([]);
  });
  it("Polymarket can identify an underdog, but cannot override independent historical probability",()=>{
    const market=selectBotStrategies({...base,vrs:null,marketUnderdogTeamId:"team-a"},now);
    expect(market.some(p=>p.mode==="underdog")).toBe(true);
    const opposite=selectBotStrategies({...base,vrs:null,marketUnderdogTeamId:"team-b"},now);
    expect(opposite.some(p=>p.mode==="underdog")).toBe(false);
  });
  it("a Valve favorite is never mislabelled as an underdog",()=>{
    const picks=selectBotStrategies({...base,
      vrs:{publishedOn:"2026-10-20",team1Position:4,team2Position:30}},now);
    expect(picks.map(x=>x.mode)).not.toContain("underdog");
  });
  it("doesn't classify a stale or absent Valve VRS as a zebra",()=>{
    expect(selectBotStrategies({...base,vrs:null},now).some(x=>x.mode==="underdog")).toBe(false);
    expect(selectBotStrategies({...base,vrs:{publishedOn:"2026-01-01",
      team1Position:30,team2Position:4}},now).some(x=>x.mode==="underdog")).toBe(false);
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
