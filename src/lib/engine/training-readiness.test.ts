import {describe,it,expect} from "vitest";
import {trainingGate,GATE_LABELS,type ReadinessInput} from "./training-readiness";
const now=Date.parse("2026-11-02T15:00:00Z");
const input:ReadinessInput={
  status:"upcoming",scheduledAt:"2026-11-03T15:00:00Z",now,
  hasTeams:true,finishedGames:280,team1Games:12,team2Games:11,
  backtestSamples:51,marketVerified:true,probability:.64,
};
describe("independent transparent CS2 bot release gate",()=>{
  it("approves an upcoming verified match with sufficient evidence",()=>{
    expect(trainingGate(input)).toBe("ready");
    expect(GATE_LABELS.ready).toMatch(/CS2 Intelligence AI/);
  });
  it("does not publish with no market regardless of statistical strength",()=>{
    expect(trainingGate({...input,marketVerified:false,probability:.99}))
      .toBe("market_not_verified");
  });
  it("keeps strict samples for both teams and out-of-sample validation",()=>{
    expect(trainingGate({...input,team1Games:4})).toBe("insufficient_team_history");
    expect(trainingGate({...input,team2Games:0})).toBe("insufficient_team_history");
    expect(trainingGate({...input,backtestSamples:19})).toBe("insufficient_backtest");
    expect(trainingGate({...input,finishedGames:49})).toBe("insufficient_archive");
  });
  it("does not create pregame picks after kickoff or outside provider window",()=>{
    expect(trainingGate({...input,status:"live"})).toBe("not_upcoming");
    expect(trainingGate({...input,scheduledAt:new Date(now+30_000).toISOString()}))
      .toBe("outside_market_window");
    expect(trainingGate({...input,scheduledAt:new Date(now+6*86400_000).toISOString()}))
      .toBe("outside_market_window");
  });
  it("rejects weak signals without treating Polymarket odds as probability inputs",()=>{
    expect(trainingGate({...input,probability:.52})).toBe("weak_signal");
    expect(trainingGate({...input,probability:null})).toBe("weak_signal");
    expect(trainingGate({...input,probability:.42})).toBe("ready");
  });
});
