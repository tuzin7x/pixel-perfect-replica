import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({insights:vi.fn(),strategies:vi.fn()}));
vi.mock("@/lib/opinions/pregame-insights.server",()=>({computePregameInsights:mocks.insights}));
vi.mock("./pick-display",()=>({pickDisplay:()=>({side:"team1"})}));
vi.mock("./engine/bot-winrate",async original=>({
  ...await original<typeof import("./engine/bot-winrate")>(),selectBotStrategies:mocks.strategies,
}));
vi.mock("./valve-ranking.server",()=>({latestValveRanking:async()=>null}));
vi.mock("./polymarket/market-data.server",()=>({getPolymarketQuotesForFixtures:async()=>({quotes:{}})}));
vi.mock("./postgame-review.server",()=>({reviewSettledPicks:async()=>0}));
import {resolveFinishedPredictions} from "@/lib/settlement/settlement.server";
import {refreshBotWinrate} from "./bot-winrate.server";

const now="2026-11-05T12:00:00.000Z";
const past="2026-11-03T12:00:00.000Z";
const created="2026-11-02T12:00:00.000Z";
const future="2026-11-06T12:00:00.000Z";
const uuid=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");
type Row=Record<string,any>;

/** Exercise the real orchestration against filtered rows. The existing-pick
 * read has a 100-row cap, making legacy-mode fanout observable independently
 * of the candidate-universe reads (whose separate limits are unchanged).
 */
function database(tables:Record<string,Row[]>,failure?:{table:string;read:number}){
  const lookups:Array<{table:string;ids:string[];columns:string}>=[];
  const updates:Array<{table:string;patch:Row}>=[];
  const upserts:Row[]=[];
  const reads:Record<string,number>={};
  const db={from:(table:string)=>{
    const filters:Array<(r:Row)=>boolean>=[];
    const order:string[]=[];
    let columns="",limit=Infinity,patch:Row|null=null,inserts:Row[]|null=null;
    let ids:string[]|null=null;
    const q:any={
      select:(s:string)=>{columns=s;return q;},
      eq:(k:string,v:unknown)=>{filters.push(r=>r[k]===v);return q;},
      is:(k:string,v:unknown)=>{filters.push(r=>r[k]===v);return q;},
      gt:(k:string,v:string)=>{filters.push(r=>r[k]>v);return q;},
      lte:(k:string,v:string)=>{filters.push(r=>r[k]<=v);return q;},
      in:(k:string,values:string[])=>{
        if(k==="id"||k==="match_id")ids=[...values];
        filters.push(r=>values.includes(r[k]));return q;
      },
      order:(k:string)=>{order.push(k);return q;},
      limit:(n:number)=>{limit=n;return q;},
      or:(s:string)=>{
        const values=[...s.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(x=>JSON.parse(x[0]));
        const key=s.slice(0,s.indexOf(".gt."));
        filters.push(r=>r[key]>values[0]||(r[key]===values[1]&&r.id>values[2]));return q;
      },
      update:(value:Row)=>{patch=value;return q;},
      upsert:(rows:Row[])=>{inserts=rows;return q;},
      then:(resolve:(v:unknown)=>unknown)=>{
        if(inserts){
          upserts.push(...inserts);
          const added:Row[]=[];
          for(const row of inserts){
            if((tables[table]??[]).some(r=>r.match_id===row.match_id&&r.mode===row.mode))continue;
            const saved={...row,id:"pick-"+row.match_id,created_at:now,outcome:"pending"};
            (tables[table]??=[]).push(saved);added.push(saved);
          }
          return Promise.resolve(resolve({data:added,error:null}));
        }
        if(ids&&!patch){
          lookups.push({table,ids,columns});reads[table]=(reads[table]??0)+1;
          if(failure?.table===table&&failure.read===reads[table])
            return Promise.resolve(resolve({data:null,error:new Error("lookup failed")}));
        }
        let rows=(tables[table]??[]).filter(r=>filters.every(f=>f(r)));
        for(const k of order.slice().reverse())rows.sort((a,b)=>a[k]===b[k]?0:a[k]<b[k]?-1:1);
        if(table==="bot_picks"&&columns==="match_id,mode")rows=rows.slice(0,100);
        rows=rows.slice(0,limit);
        if(patch){updates.push({table,patch});for(const r of rows)Object.assign(r,patch);}
        return Promise.resolve(resolve({data:rows.map(r=>({...r})),error:null}));
      },
    };
    return q;
  }};
  return {db,lookups,updates,upserts};
}

function fixture(i:number,status="finished"):Row{
  return {id:uuid(i),status,format:"BO3",team1_id:"A",team2_id:"B",
    team1_score:2,team2_score:0,scheduled_at:status==="upcoming"?future:past,
    team1:{name:"Equipe A"},team2:{name:"Equipe B"}};
}
function forecast(i:number,m:Row):Row{
  return {id:"forecast-"+i,match_id:m.id,created_at:created,resolved_at:null,
    model_version_id:"elo-series-v1",team1_win_prob:.65,is_pre_match:true,data_quality:{},
    inputs_snapshot:{team1Id:m.team1_id,team2Id:m.team2_id,fixtureScheduledAt:m.scheduled_at}};
}

beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime(now);vi.clearAllMocks();
  mocks.insights.mockImplementation(async(_db,{matchIds})=>({insights:Object.fromEntries(
    matchIds.map((id:string)=>[id,{assessment:{},recordedPregameModel:true}]))}));
  mocks.strategies.mockImplementation(input=>[{mode:"ai",teamId:input.team1Id,
    teamName:input.team1Name,modelProbability:.65,reason:"Registro de teste",evidence:[]}]);
});
afterEach(()=>vi.useRealTimers());

describe("bounded official-result lookups",()=>{
  it("resolves more than 80 distinct fixtures, deduplicates IDs and retains pure result guards",async()=>{
    const matches=Array.from({length:181},(_,i)=>fixture(i));
    matches[1]!.format=null;matches[2]!.team1_score=1;
    const predictions=matches.map((m,i)=>forecast(i,m));
    predictions.push(forecast(999,matches[0]!));
    const state=database({matches,predictions});
    const result=await resolveFinishedPredictions(state.db);
    expect(result).toEqual({resolved:180,skipped:{no_official_result:2}});
    const batches=state.lookups.filter(r=>r.table==="matches");
    expect(batches.map(r=>r.ids.length)).toEqual([80,80,21]);
    expect(new Set(batches.flatMap(r=>r.ids)).size).toBe(181);
    expect(batches.every(r=>r.columns.includes("format"))).toBe(true);
    expect(state.updates.every(r=>r.table==="predictions"&&
      Object.keys(r.patch).sort().join(",")==="actual_winner_team_id,brier,log_loss,resolved_at")).toBe(true);
    expect(await resolveFinishedPredictions(state.db)).toEqual({resolved:0,skipped:{no_official_result:2}});
    expect(state.updates).toHaveLength(180);
  });
  it("does not write from the current page if a later result batch fails",async()=>{
    const matches=Array.from({length:161},(_,i)=>fixture(i));
    const state=database({matches,predictions:matches.map((m,i)=>forecast(i,m))},
      {table:"matches",read:2});
    await expect(resolveFinishedPredictions(state.db)).rejects.toThrow("Falha ao conferir resultados oficiais");
    expect(state.updates).toEqual([]);
  });
});

describe("Bot WinRate publication lookup limits",()=>{
  function setup(existing=false,failure?:{table:string;read:number}){
    const matches=Array.from({length:161},(_,i)=>fixture(i,"upcoming"));
    const bot_picks=matches.flatMap(m=>(existing?["sniper","analyst","underdog","ai"]:[])
      .map(mode=>({id:mode+"-"+m.id,match_id:m.id,mode,outcome:"void"})));
    return database({matches,predictions:matches.map((m,i)=>forecast(i,m)),bot_picks,
      model_versions:[{id:"elo-series-v1",status:"active"}]},failure);
  }
  it("publishes all eligible fixtures across batches and does not duplicate them on retry",async()=>{
    const state=setup();
    expect(await refreshBotWinrate(state.db)).toMatchObject({added:161});
    const batches=state.lookups.filter(r=>r.table==="matches");
    expect(batches.map(r=>r.ids.length)).toEqual([80,80,1]);
    expect(state.upserts).toHaveLength(161);
    expect(state.upserts.every(r=>r.mode==="ai"&&r.stake_units===0&&r.odds_decimal===null)).toBe(true);
    expect(await refreshBotWinrate(state.db)).toMatchObject({added:0});
    expect(state.upserts).toHaveLength(161);
  });
  it("does not let legacy modes hide existing AI picks behind a 100-row response cap",async()=>{
    const state=setup(true);
    expect(await refreshBotWinrate(state.db)).toMatchObject({added:0});
    expect(state.upserts).toEqual([]);
    expect(state.lookups.filter(r=>r.table==="bot_picks").map(r=>r.ids.length)).toEqual([80,80,1]);
  });
  it.each(["matches","bot_picks"])("fails before any publication if a later %s batch fails",async table=>{
    const state=setup(false,{table,read:2});
    await expect(refreshBotWinrate(state.db)).rejects.toThrow("lookup failed");
    expect(state.upserts).toEqual([]);
  });
  it("still requires the current main's official model qualification",async()=>{
    const state=setup();
    mocks.insights.mockImplementation(async(_db,{matchIds})=>({insights:Object.fromEntries(
      matchIds.map((id:string)=>[id,{assessment:{},recordedPregameModel:false}]))}));
    expect(await refreshBotWinrate(state.db)).toMatchObject({added:0});
    expect(state.upserts).toEqual([]);
    expect(mocks.strategies).not.toHaveBeenCalled();
  });
});
