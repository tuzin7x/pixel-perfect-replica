import {describe,expect,it} from "vitest";
import {hasRealOdd,pricedBotStats} from "./bot-priced-stats";

const row=(o:Partial<Parameters<typeof pricedBotStats>[0][number]>)=>({mode:"ai",outcome:"won",odds:2,stake:1,profit:1,createdAt:"2026-11-01T00:00:00Z",...o});

describe("Bot WinRate counts only picks with a real odd", () => {
  it("leaves out picks without odd (null, 0, 1)", () => {
    const s=pricedBotStats([row({odds:null}),row({odds:1}),row({odds:0,outcome:"lost"}),row({})]);
    expect(s.total).toBe(1);
    expect(s.wins).toBe(1);
    expect(s.losses).toBe(0);
    expect(s.winrate).toBe(1);
  });
  it("is empty when no pick has an odd", () => {
    const s=pricedBotStats([row({odds:null}),row({odds:null,outcome:"lost"})]);
    expect(s).toMatchObject({total:0,wins:0,losses:0,winrate:null,staked:0,roi:null});
  });
  it("sums units, ROI and drawdown in time order", () => {
    const s=pricedBotStats([
      row({createdAt:"2026-11-03T00:00:00Z",outcome:"lost",profit:-1}),
      row({createdAt:"2026-11-01T00:00:00Z",outcome:"won",odds:1.5,profit:0.5}),
      row({createdAt:"2026-11-04T00:00:00Z",outcome:"pending",profit:null}),
    ]);
    expect(s).toMatchObject({total:3,wins:1,losses:1,pending:1,staked:2,units:-0.5,roi:-0.25,drawdown:1});
  });
  it("hasRealOdd", () => {
    expect([hasRealOdd(1.01),hasRealOdd(1),hasRealOdd(null),hasRealOdd(Number.NaN)]).toEqual([true,false,false,false]);
  });
});
