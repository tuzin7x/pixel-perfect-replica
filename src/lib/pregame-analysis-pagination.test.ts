import {describe,expect,it,vi} from "vitest";
import {snapshotPregameAnalyses,OPINION_ANALYSIS_VERSION} from "./pregame-opinions.server";

vi.mock("./pregame-insights.server",()=>({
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
  it("records eligible fixtures beyond a completed first 300 and server caps",async()=>{
    const now=Date.parse("2026-11-04T04:00:00Z");
    const at=new Date(now+2*3600_000).toISOString();
    const fixtures=Array.from({length:655},(_,i)=>({
      id:id(i),status:"upcoming",scheduled_at:at,
      team1_id:"team-A",team2_id:"team-B",
    }));
    const done=fixtures.slice(0,650).map(r=>({
      match_id:r.id,analysis_version:OPINION_ANALYSIS_VERSION,
    }));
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
    const result=await snapshotPregameAnalyses(db,now,5);
    expect(result).toBe(5);
    expect(inserted.map(x=>x.match_id)).toEqual(fixtures.slice(650).map(x=>x.id));
    expect(matchReads).toBeGreaterThan(6);
    expect(inserted.every(x=>x.analysis_version===OPINION_ANALYSIS_VERSION)).toBe(true);
  });

  it("does no database work for zero or invalid budgets",async()=>{
    const db={from:()=>{throw new Error("unexpected database read");}};
    expect(await snapshotPregameAnalyses(db,Date.now(),0)).toBe(0);
    expect(await snapshotPregameAnalyses(db,Date.now(),-1)).toBe(0);
    expect(await snapshotPregameAnalyses(db,Date.now(),NaN)).toBe(0);
  });
});
