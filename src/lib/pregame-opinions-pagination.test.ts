import {describe,expect,it} from "vitest";
import {recordPregameOpinions} from "./pregame-opinions.server";

const id=(n:number)=>"00000000-0000-0000-0000-"+String(n).padStart(12,"0");

/** Server imposes a cap smaller than the requested page size. Every fixture
 * already has an immutable pick, so no provider or model call is necessary. */
describe("pregame fixture traversal",()=>{
  it("checks all eligible fixtures past server row caps and timestamp ties",async()=>{
    const now=Date.parse("2026-11-04T04:00:00Z");
    const scheduled_at=new Date(now+2*3600_000).toISOString();
    const fixtures=Array.from({length:655},(_,i)=>({
      id:id(i),status:"upcoming",scheduled_at,format:"BO3",
      team1_id:"A",team2_id:"B",team1:{name:"A"},team2:{name:"B"},
    }));
    const reads:{table:string;count:number}[]=[];
    const db={from:(table:string)=>{
      const filters:Array<(r:any)=>boolean>=[];
      const orders:string[]=[];
      let limit=Infinity;
      const q:any={
        select:()=>q,
        in:(key:string,values:any[])=>{filters.push(r=>values.includes(r[key]));return q;},
        not:(key:string,_op:string,value:any)=>{if(value===null)filters.push(r=>r[key]!==null);return q;},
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
        then:(resolve:(result:any)=>void)=>{
          const source=table==="matches"?fixtures:fixtures.map(r=>({match_id:r.id}));
          const data=source.filter(r=>filters.every(f=>f(r))).sort((a:any,b:any)=>{
            for(const key of orders)if(a[key]!==b[key])return a[key]<b[key]?-1:1;
            return 0;
          }).slice(0,Math.min(limit,table==="matches"?100:200));
          reads.push({table,count:data.length});
          return Promise.resolve(resolve({data,error:null}));
        },
      };
      return q;
    }};
    const result=await recordPregameOpinions(db,now,{paused:false});
    expect(result).toEqual({recorded:0,checked:655});
    // Seven non-empty capped pages plus one empty terminal read establish exhaustion.
    expect(reads.filter(r=>r.table==="matches"&&r.count>0).length).toBe(7);
    expect(reads.filter(r=>r.table==="matches"&&r.count===0).length).toBe(1);
    expect(reads.filter(r=>r.table==="pregame_opinions").length).toBe(4);
  });
});
