import {describe,expect,it,vi} from "vitest";
import {pendingLedgerPages} from "./pending-ledger-pages";
import {findMaturedPicks} from "@/lib/bot-winrate.server";
import {settlePregameOpinions} from "@/lib/pregame-opinions.server";
import {resolveFinishedPredictions} from "@/lib/settlement/settlement.server";
import {settleCatalogSignals} from "@/lib/bot-catalog-ledger.server";

const created="2026-11-02T18:00:00.123456+00:00";
const kickoff="2026-11-02T19:30:00.000000+00:00";
const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");
type Row=Record<string,any>;

/** In-memory PostgREST query semantics, including shrinking pending filters. */
function database(tables:Record<string,Row[]>,serverRowCap=Infinity,noOpUpdates=new Set<string>()){
  const reads:Array<{table:string;cursor:string|null;cutoff:string|null}>=[];
  const updates:Array<{table:string;id:string}>=[];
  let failureAt:number|null=null,readCount=0;
  const db={from:(table:string)=>{
    const filters:Array<(row:Row)=>boolean>=[];
    const order:string[]=[];
    let size=Infinity,patch:Row|null=null,cursor:string|null=null,cutoff:string|null=null;
    const q:any={
      select:()=>q,
      eq:(key:string,value:unknown)=>{filters.push(r=>r[key]===value);return q;},
      is:(key:string,value:unknown)=>{filters.push(r=>r[key]===value);return q;},
      in:(key:string,values:unknown[])=>{filters.push(r=>values.includes(r[key]));return q;},
      lt:(key:string,value:string)=>{filters.push(r=>r[key]<value);return q;},
      gte:(key:string,value:string)=>{filters.push(r=>r[key]>=value);return q;},
      lte:(key:string,value:string)=>{cutoff=value;filters.push(r=>r[key]<=value);return q;},
      order:(key:string)=>{order.push(key);return q;},
      limit:(value:number)=>{size=value;return q;},
      update:(value:Row)=>{patch=value;return q;},
      or:(value:string)=>{
        cursor=value;
        const literals=[...value.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(x=>JSON.parse(x[0]));
        const key=value.slice(0,value.indexOf(".gt."));
        filters.push(r=>r[key]>literals[0]||(r[key]===literals[1]&&r.id>literals[2]));
        return q;
      },
      then:(resolve:(value:unknown)=>unknown)=>{
        if(!patch){
          reads.push({table,cursor,cutoff});readCount++;
          if(failureAt===readCount)return Promise.resolve(resolve({data:null,error:new Error("database unavailable")}));
        }
        const rows=(tables[table]??[]).filter(r=>filters.every(f=>f(r))).sort((a,b)=>{
          for(const key of order){if(a[key]!==b[key])return a[key]<b[key]?-1:1;}
          return 0;
        }).slice(0,Math.min(size,serverRowCap));
        // Simulate another cron settling first, so conditional UPDATE affects 0 rows.
        const affected=patch&&noOpUpdates.has(table)?[]:rows;
        if(patch)for(const r of affected){Object.assign(r,patch);updates.push({table,id:r.id});}
        return Promise.resolve(resolve({data:affected.map(r=>({...r})),error:null}));
      },
    };
    return q;
  }};
  return {db,reads,updates,failOnRead:(n:number)=>{failureAt=n;}};
}

describe("pending keyset traversal",()=>{
  it("advances through timestamp ties while settled rows disappear and old invalid rows remain",async()=>{
    const tables={ledger:Array.from({length:9},(_,i)=>({id:id(i),created_at:created,outcome:"pending"}))};
    const state=database(tables);
    const seen:string[]=[];
    for await(const page of pendingLedgerPages<Row&{id:string}>(
      ()=>state.db.from("ledger").select("*").eq("outcome","pending"),"created_at",kickoff,3)){
      seen.push(...page.map(r=>r.id));
      for(const row of page)if(row.id!==id(0))
        await state.db.from("ledger").update({outcome:"won"}).eq("id",row.id);
    }
    expect(seen).toEqual(Array.from({length:9},(_,i)=>id(i)));
    expect(new Set(seen).size).toBe(9);
    expect(tables.ledger.filter(r=>r.outcome==="pending").map(r=>r.id)).toEqual([id(0)]);
    expect(state.reads[1]?.cursor).toContain(created); // microseconds preserved
    expect(state.reads.every(r=>r.cutoff===kickoff)).toBe(true);
  });
  it("keeps the run cutoff fixed when the clock advances and new records arrive",async()=>{
    vi.useFakeTimers();vi.setSystemTime("2026-11-02T19:30:00Z");
    try{
      const tables={ledger:[{id:id(1),created_at:created,outcome:"pending"}]};
      const state=database(tables);
      const seen:string[]=[];
      for await(const page of pendingLedgerPages<Row&{id:string}>(
        ()=>state.db.from("ledger").select("*").eq("outcome","pending"),"created_at",undefined,1)){
        seen.push(...page.map(r=>r.id));
        vi.setSystemTime("2026-11-02T21:00:00Z");
        tables.ledger.push({id:id(2),created_at:"2026-11-02T20:00:00.000000+00:00",outcome:"pending"});
      }
      expect(seen).toEqual([id(1)]);
      expect(state.reads.every(r=>r.cutoff==="2026-11-02T19:30:00.000Z")).toBe(true);
    }finally{vi.useRealTimers();}
  });
  it("continues after a short page caused by a lower server row cap",async()=>{
    const state=database({ledger:Array.from({length:7},(_,i)=>({id:id(i),created_at:created}))},2);
    const seen:string[]=[];
    for await(const page of pendingLedgerPages<Row&{id:string}>(
      ()=>state.db.from("ledger").select("*"),"created_at",kickoff,5))seen.push(...page.map(r=>r.id));
    expect(seen).toEqual(Array.from({length:7},(_,i)=>id(i)));
  });
  it("propagates a later page failure and allows an idempotent retry",async()=>{
    const tables={ledger:Array.from({length:5},(_,i)=>({id:id(i),created_at:created,outcome:"pending"}))};
    const state=database(tables);state.failOnRead(2);
    const run=async()=>{
      for await(const page of pendingLedgerPages<Row&{id:string}>(
        ()=>state.db.from("ledger").select("*").eq("outcome","pending"),"created_at",kickoff,2))
        for(const row of page)await state.db.from("ledger").update({outcome:"won"}).eq("id",row.id).eq("outcome","pending");
    };
    await expect(run()).rejects.toThrow("database unavailable");
    expect(state.updates).toHaveLength(2);
    await run();
    expect(state.updates).toHaveLength(5);
    expect(new Set(state.updates.map(r=>r.id)).size).toBe(5);
  });
  it("fails a non-advancing backend page instead of looping indefinitely",async()=>{
    const q:any={lte:()=>q,order:()=>q,limit:()=>q,or:()=>q,
      then:(resolve:any)=>Promise.resolve(resolve({data:[{id:id(0),created_at:created}],error:null}))};
    const read=async()=>{for await(const _ of pendingLedgerPages(()=>q,"created_at",kickoff,1)){/* read all */}};
    await expect(read()).rejects.toThrow("sem avanço");
  });
});

describe("settlement reaches records beyond a permanently invalid oldest batch",()=>{
  const count=650,blocked=320;
  function setup(){
    const snapshot={team1Id:"A",team2Id:"B",fixtureScheduledAt:kickoff};
    const predictions=Array.from({length:count},(_,i)=>({id:id(i),match_id:"match",
      created_at:created,team1_win_prob:.6,resolved_at:null,inputs_snapshot:i<blocked?{}:snapshot}));
    const matches=[{id:"match",status:"finished",format:"BO3",scheduled_at:kickoff,
      team1_id:"A",team2_id:"B",team1_score:2,team2_score:1},
      {id:"pending",status:"upcoming",format:"BO3",scheduled_at:kickoff,
        team1_id:"A",team2_id:"B",team1_score:null,team2_score:null}];
    const bot_picks=Array.from({length:count},(_,i)=>({id:id(i),match_id:"match",prediction_id:id(i),
      created_at:created,scheduled_at:kickoff,predicted_team_id:"A",odds_decimal:null,stake_units:0,outcome:"pending"}));
    const pregame_opinions=Array.from({length:count},(_,i)=>({id:id(i),match_id:i<blocked?"pending":"match",
      recorded_at:created,scheduled_at:kickoff,picked_team_id:"A",team1_id:"A",team2_id:"B",outcome:"pending"}));
    return {predictions,matches,bot_picks,pregame_opinions};
  }
  it("counts no forecast as resolved when a parallel cron won the update",async()=>{
    const tables=setup();
    tables.predictions=tables.predictions.slice(-1);
    const state=database(tables,Infinity,new Set(["predictions"]));
    expect((await resolveFinishedPredictions(state.db)).resolved).toBe(0);
    expect(state.updates).toEqual([]);
  });
  for(const ledger of ["predictions","bot_picks","pregame_opinions"] as const){
    it(`${ledger}: settles every eligible row once, across page boundaries and repeated runs`,async()=>{
      const tables=setup(),state=database(tables);
      const run=async()=>ledger==="predictions"?(await resolveFinishedPredictions(state.db)).resolved:
        ledger==="bot_picks"?findMaturedPicks(state.db):settlePregameOpinions(state.db);
      expect(await run()).toBe(count-blocked);
      expect(state.updates.filter(r=>r.table===ledger).map(r=>r.id))
        .toEqual(Array.from({length:count-blocked},(_,i)=>id(i+blocked)));
      expect(await run()).toBe(0);
      expect(state.updates.filter(r=>r.table===ledger)).toHaveLength(count-blocked);
    });
  }
});

describe("catalog settlement paginates both pending signals and every result candidate",()=>{
  const signal=(n:number,team1="A",team2="B")=>({id:id(n),team1_id:team1,team2_id:team2,
    scheduled_at:kickoff,picked_team_id:team1,outcome:"pending"});
  const results=()=>Array.from({length:1705},(_,i)=>({id:id(i),status:"finished",format:"BO3",
    scheduled_at:new Date(Date.parse(kickoff)+i*1000).toISOString(),
    team1_id:i===0?"A":"C",team2_id:i===0?"B":"D",team1_score:2,team2_score:1}));

  it("does not inflate settled signal count when another worker won the conditional update",async()=>{
    const state=database({bot_catalog_signals:[signal(1)],matches:results()},
      Infinity,new Set(["bot_catalog_signals"]));
    expect(await settleCatalogSignals(state.db)).toBe(0);
    expect(state.updates).toEqual([]);
  });
  it("finds the older official result beyond the former newest-1600 window",async()=>{
    const state=database({bot_catalog_signals:[signal(1)],matches:results()});
    expect(await settleCatalogSignals(state.db)).toBe(1);
    expect(state.updates).toEqual([{table:"bot_catalog_signals",id:id(1)}]);
    expect(state.reads.filter(r=>r.table==="matches"&&r.cursor!==null).length).toBeGreaterThan(0);
  });
  it("keeps an ambiguous signal pending when the other matching result is on a later page",async()=>{
    const matches=results();
    matches[1001]={...matches[1001]!,team1_id:"A",team2_id:"B",team1_score:0,team2_score:2};
    const state=database({bot_catalog_signals:[signal(1)],matches});
    expect(await settleCatalogSignals(state.db)).toBe(0);
    expect(state.updates).toEqual([]);
  });
  it("reaches signals past 180 unmatched oldest records without duplicate settlement",async()=>{
    const matches=results();
    const state=database({bot_catalog_signals:Array.from({length:220},(_,i)=>
      i<180?signal(i,"X","Y"):signal(i)),matches});
    expect(await settleCatalogSignals(state.db)).toBe(40);
    expect(state.updates.map(r=>r.id)).toEqual(Array.from({length:40},(_,i)=>id(i+180)));
    expect(await settleCatalogSignals(state.db)).toBe(0);
    expect(state.updates).toHaveLength(40);
  });
  it("does not commit an apparently unique result before every candidate page succeeds",async()=>{
    const state=database({bot_catalog_signals:[signal(1)],matches:results()});
    state.failOnRead(3); // second candidate page, after the matching first-page result
    await expect(settleCatalogSignals(state.db)).rejects.toThrow("database unavailable");
    expect(state.updates).toEqual([]);
    expect(await settleCatalogSignals(state.db)).toBe(1);
    expect(state.updates).toHaveLength(1);
  });
});

describe("officially cancelled fixture with a future kickoff (PandaScore 1786695 case)",()=>{
  const future="2999-01-01T16:00:00.000000+00:00";
  const op=(n:number,match:string,extra:Row={})=>({id:id(n),match_id:match,recorded_at:created,
    scheduled_at:future,picked_team_id:"A",team1_id:"A",team2_id:"B",outcome:"pending",...extra});
  const fixture=(mid:string,status:string)=>({id:mid,status,format:"BO3",scheduled_at:future,
    team1_id:"A",team2_id:"B",team1_score:null,team2_score:null});
  it("voids only the cancelled fixture, never scores W/L, and is idempotent",async()=>{
    const tables={pregame_opinions:[op(1,"cancel"),op(2,"later"),op(3,"moved")],
      matches:[fixture("cancel","cancelled"),fixture("later","upcoming"),fixture("moved","postponed")]};
    const state=database(tables);
    expect(await settlePregameOpinions(state.db)).toBe(1);
    expect(tables.pregame_opinions.map(o=>o.outcome)).toEqual(["void","pending","pending"]);
    expect((tables.pregame_opinions[0] as Row|undefined)?.winner_team_id).toBeUndefined();
    expect(await settlePregameOpinions(state.db)).toBe(0);
    expect(state.updates.filter(u=>u.table==="pregame_opinions")).toHaveLength(1);
  });
});
