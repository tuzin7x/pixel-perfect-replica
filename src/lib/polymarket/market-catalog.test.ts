import {describe,expect,it} from "vitest";
import {cs2CatalogFromEvents} from "./market-catalog";
import type {GammaEvent} from "./market-data";
const now=Date.parse("2026-11-02T19:15:00Z");
const game:GammaEvent={
  id:"123",slug:"cs2-furia-navi-2026-11-03",
  title:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing Group A",
  active:true,closed:false,
  markets:[
    {id:"m1",groupItemTitle:"Match Winner",
      question:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing Group A",
      outcomes:'["FURIA","Natus Vincere"]',
      gameStartTime:"2026-11-03 09:30:00+00",active:true,closed:false,acceptingOrders:true},
    {id:"m2",groupItemTitle:"Map 1 Winner",
      question:"Counter-Strike: FURIA vs Natus Vincere (BO3) - Map 1 Winner",
      outcomes:'["FURIA","Natus Vincere"]',
      gameStartTime:"2026-11-03 09:30:00+00",active:true,closed:false,acceptingOrders:true},
  ],
};
describe("Polymarket direct CS2 series market catalog",()=>{
  it("lists a real Gamma match missing from PandaScore, without inventing prices",()=>{
    const results=cs2CatalogFromEvents([game],now);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      marketId:"m1",team1:"FURIA",team2:"Natus Vincere",
      tournament:"IEM Beijing Group A",format:"BO3",
      marketUrl:"https://polymarket.com/event/cs2-furia-navi-2026-11-03",
    });
    expect("odds" in results[0]!).toBe(false);
  });
  it("does not include map winners, suspended, or duplicate events",()=>{
    expect(cs2CatalogFromEvents([game,game],now)).toHaveLength(1);
    expect(cs2CatalogFromEvents([{...game,closed:true}],now)).toEqual([]);
    expect(cs2CatalogFromEvents([{...game,markets:game.markets!.map(x=>({...x,acceptingOrders:false}))}],now)).toEqual([]);
    expect(cs2CatalogFromEvents([{...game,markets:[game.markets![1]!]}],now)).toEqual([]);
  });
  it("uses the actual match time, not Gamma event creation time",()=>{
    const inSixMonths={...game,markets:game.markets!.map(x=>({...x,gameStartTime:"2027-05-03 09:30:00+00"}))};
    expect(cs2CatalogFromEvents([inSixMonths],now)).toEqual([]);
    const old={...game,markets:game.markets!.map(x=>({...x,gameStartTime:"2026-05-03 09:30:00+00"}))};
    expect(cs2CatalogFromEvents([old],now)).toEqual([]);
  });
  it("retains recently started markets without pretending live status is confirmed",()=>{
    const started={...game,markets:game.markets!.map(x=>({...x,gameStartTime:"2026-11-02 18:30:00+00"}))};
    const result=cs2CatalogFromEvents([started],now);
    expect(result[0]?.startedBySchedule).toBe(true);
  });
});
