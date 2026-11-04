import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { loadPregameModelRows } from "./pregame-model-loader.server";

const fake = (i:number,matchId:string) => ({
  match_id:matchId,created_at:new Date(1_730_000_000_000+i*1000).toISOString(),
  model_version_id:"elo-series-v1",team1_win_prob:0.6,
  is_pre_match:true,data_quality:{},
});
function dbMock(rows:ReturnType<typeof fake>[],fail=false) {
  const calls:Array<{ids:string[];from:number;to:number}> = [];
  let writes=0;
  const db={
    from(table:string) {
      if(table!=="predictions")throw Error("Unexpected table");
      let ids:string[]=[];
      const q={
        select(_fields:string){return q;},
        in(_col:string,values:string[]){ids=values;return q;},
        eq(_col:string,_value:unknown){return q;},
        order(_col:string,_opts:unknown){return q;},
        async range(from:number,to:number){
          calls.push({ids:[...ids],from,to});
          return {
            data:fail?null:rows.filter(r=>ids.includes(r.match_id)).slice(from,to+1),
            error:fail?{message:"offline"}:null,
          };
        },
        insert(){writes++;throw Error("Read-only loader must never insert");},
      };
      return q;
    },
  };
  return { db:db as unknown as SupabaseClient<Database>, calls, get writes(){return writes;} };
}
describe("registered model fixture coverage",()=>{
  it("does not hide predictions when the dashboard has more than 100 models",async()=>{
    const rows=Array.from({length:120},(_,i)=>fake(i,"m"+i));
    const fixtureIds=rows.map(x=>x.match_id);
    const state=dbMock(rows);
    const fetched=await loadPregameModelRows(state.db,fixtureIds);
    expect(fetched).toHaveLength(120);
    expect(new Set(fetched.map(x=>x.match_id)).size).toBe(120);
    expect(state.calls).toHaveLength(3);
    expect(state.calls.every(x=>x.ids.length===40)).toBe(true);
    expect(state.writes).toBe(0);
  });
  it("paginates more than 500 forecasts in a single fixture chunk",async()=>{
    const rows=Array.from({length:501},(_,i)=>fake(i,"fixture"));
    const state=dbMock(rows);
    const fetched=await loadPregameModelRows(state.db,["fixture","fixture"]);
    expect(fetched).toHaveLength(501);
    expect(state.calls).toEqual([
      {ids:["fixture"],from:0,to:499},
      {ids:["fixture"],from:500,to:999},
    ]);
  });
  it("propagates source errors rather than hiding valid forecasts",async()=>{
    const state=dbMock([],true);
    await expect(loadPregameModelRows(state.db,["m1"])).rejects.toThrow("Falha ao consultar");
    expect(state.writes).toBe(0);
  });
  it("does not query or invent predictions without fixtures",async()=>{
    const state=dbMock([]);
    expect(await loadPregameModelRows(state.db,[])).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });
});
