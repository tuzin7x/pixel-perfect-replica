import {describe,expect,it,vi} from "vitest";
import {snapshotPregameAnalyses,OPINION_ANALYSIS_VERSION,ANALYSIS_T3H_VERSION} from "./pregame-opinions.server";

vi.mock("@/lib/opinions/pregame-insights.server",()=>({
  computePregameInsights:vi.fn(async(_db:unknown,input:{matchIds:string[]})=>({
    insights:Object.fromEntries(input.matchIds.map(id=>[id,{
      pickTeamId:null,
      assessment:{kind:"neutral",summary:"Análise salva; sem vencedor validado.",evidenceGrade:{level:0}},
      coverage:{coveragePct:0,factors:[]},
    }])),
  })),
}));

const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");

/** Reproduce a PostgREST cap at 100 rows: all first 650 fixtures have
 * already been snapshotted; the recorder must reach the final five. */
describe("pregame analysis snapshot traversal",()=>{
  const run=async(hoursAhead:number,doneVersions:string[],budget=5)=>{
    const now=Date.parse("2026-11-04T04:00:00Z");
    const at=new Date(now+hoursAhead*3600_000).toISOString();
    const fixtures=Array.from({length:655},(_,i)=>({
      id:id(i),status:"upcoming",scheduled_at:at,
      team1_id:"team-A",team2_id:"team-B",
    }));
    const done=fixtures.slice(0,650).flatMap(r=>doneVersions.map(v=>({
      match_id:r.id,analysis_version:v,
    })));
    const inserted:any[]=[];
    let matchReads=0;
    const db={from:(table:string)=>{
      const filters:Array<(r:any)=>boolean>=[];
      const orders:string[]=[];
      let limit=Infinity;
      const q:any={
        select:()=>q,
        in:(key:string,values:any[])=>{filters.push(r=>values.includes(r[key]));return q;},
        eq:(key:string,value:any)=>{filters.push(r=>r[key]===value);return q;},
        not:(key:string,_operator:string,value:any)=>{
          if(value===null)filters.push(r=>r[key]!==null);return q;
        },
        gt:(key:string,value:string)=>{filters.push(r=>r[key]>value);return q;},
        lte:(key:string,value:string)=>{filters.push(r=>r[key]<=value);return q;},
        order:(key:string)=>{orders.push(key);return q;},
        limit:(n:number)=>{limit=n;return q;},
        or:(expression:string)=>{
          const values=[...expression.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(x=>JSON.parse(x[0]));
          filters.push(r=>r.scheduled_at>values[0]||
            (r.scheduled_at===values[1]&&r.id>values[2]));
          return q;
        },
        upsert:(rows:any[])=>{
          inserted.push(...rows);
          return {select:async()=>({
            data:rows.map((_,i)=>({id:"inserted-"+i})),error:null,
          })};
        },
        then:(resolve:(result:any)=>void)=>{
          const data=(table==="matches"?fixtures:done)
            .filter(r=>filters.every(f=>f(r)))
            .sort((a:any,b:any)=>{
              for(const key of orders)if(a[key]!==b[key])return a[key]<b[key]?-1:1;
              return 0;
            })
            .slice(0,Math.min(limit,table==="matches"?100:200));
          if(table==="matches")matchReads++;
          return Promise.resolve(resolve({data,error:null}));
        },
      };
      return q;
    }};
    const result=await snapshotPregameAnalyses(db,now,budget);
    return {result,inserted,matchReads,fixtures};
  };
  it("records eligible fixtures beyond a completed first 300 and server caps",async()=>{
    // 4h ahead: outside the T-3h window, only the main version is due.
    const {result,inserted,matchReads,fixtures}=await run(4,[OPINION_ANALYSIS_VERSION]);
    expect(result).toBe(5);
    expect(inserted.map(x=>x.match_id)).toEqual(fixtures.slice(650).map(x=>x.id));
    expect(matchReads).toBeGreaterThan(6);
    expect(inserted.every(x=>x.analysis_version===OPINION_ANALYSIS_VERSION)).toBe(true);
  });
  it("takes a second, separately versioned snapshot in the last 3h before kickoff",async()=>{
    const {inserted,fixtures}=await run(2,[OPINION_ANALYSIS_VERSION,ANALYSIS_T3H_VERSION],10);
    // T-3h first (shorter window), then the main version of the same fixtures.
    expect(inserted.map(x=>[x.match_id,x.analysis_version])).toEqual([
      ...fixtures.slice(650).map(x=>[x.id,ANALYSIS_T3H_VERSION]),
      ...fixtures.slice(650).map(x=>[x.id,OPINION_ANALYSIS_VERSION])]);
  });

  it("does no database work for zero or invalid budgets",async()=>{
    const db={from:()=>{throw new Error("unexpected database read");}};
    expect(await snapshotPregameAnalyses(db,Date.now(),0)).toBe(0);
    expect(await snapshotPregameAnalyses(db,Date.now(),-1)).toBe(0);
    expect(await snapshotPregameAnalyses(db,Date.now(),NaN)).toBe(0);
  });
});
