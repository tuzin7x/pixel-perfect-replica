import {beforeEach,describe,expect,it,vi} from "vitest";

vi.mock("@tanstack/react-start",()=>({createServerFn:()=>({middleware:()=>({validator:()=>({handler:(fn:unknown)=>fn})})})}));
vi.mock("@/integrations/supabase/auth-middleware",()=>({requireSupabaseAuth:{}}));
vi.mock("@/lib/approved-auth",()=>({requireSupabaseAuth:{}}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:()=>({
  select:()=>({or:()=>({order:()=>({limit:async()=>({data:[],error:null})})})}),
})}}));
import {getPregameOpinionHistory,type OpinionDashboard} from "@/lib/opinions/pregame-opinions.functions";

type Row=Record<string,any>;
const raw:Row[]=Array.from({length:33},(_,i)=>({
  id:"opinion-"+String(i).padStart(3,"0"),match_id:"match-"+i,
  team1_id:"a",team2_id:"b",picked_team_id:i===30?"b":"a",
  recorded_at:"2026-11-03T10:00:00Z",scheduled_at:"2026-11-03T12:00:00Z",
  settled_at:i===32?null:"2026-11-03T14:00:00Z",
  kind:"recorded_model",basis:i===31?"model":"moderate",
  inputs:{probability1:i===30?.35:i===31?.75:i===32?null:.6496},
  outcome:i===32?"pending":i%2?"lost":"won",reference_odds:1.9,
  match:{format:"BO3",tournament:{name:"Torneio"}},
  summary:"Registro pré-jogo",evidence:[],evidence_level:1,
}));
const selects:string[]=[];
function database(){
  return {rpc:async()=>({data:false,error:null}),from:(table:string)=>{
    let columns="",start=0,end=Infinity;
    const filters:Array<(row:Row)=>boolean>=[];
    const q:any={
      select:(s:string)=>{columns=s;selects.push(s);return q;},
      order:()=>q,eq:(k:string,v:unknown)=>{filters.push(r=>r[k]===v);return q;},
      neq:(k:string,v:unknown)=>{filters.push(r=>r[k]!==v);return q;},
      not:()=>q,gte:()=>q,lte:()=>q,
      range:(a:number,b:number)=>{start=a;end=b;return q;},
      limit:(n:number)=>{end=n-1;return q;},
      in:(k:string,v:string[])=>{filters.push(r=>v.includes(r[k]));return q;},
      then:(resolve:(x:unknown)=>unknown)=>{
        let data:Row[]=table==="pregame_opinions"?raw:table==="teams"?[{id:"a",name:"A"},{id:"b",name:"B"}]:[];
        data=data.filter(r=>filters.every(f=>f(r))).slice(start,end+1).map(r=>({...r}));
        if(columns.includes("recorded_probability1:inputs->probability1"))
          data=data.map(({inputs,...row})=>({...row,recorded_probability1:inputs?.probability1??null}));
        return Promise.resolve(resolve({data,error:null,count:0}));
      },
    };
    return q;
  }};
}
const load=getPregameOpinionHistory as unknown as (args:{context:unknown;data:unknown})=>Promise<OpinionDashboard>;
function run(page=0,kind="all"){
  return load({context:{supabase:database(),userId:"viewer"},data:{
    period:"all",status:"all",page,format:"all",kind,q:"",from:null,to:null,
  }});
}
beforeEach(()=>{selects.length=0;});

describe("confidence-band snapshot API mapping",()=>{
  it("groups all scoped records before pagination using the projected snapshot probability",async()=>{
    const result=await run();
    expect(result.rows).toHaveLength(30);
    expect(result.totalRows).toBe(33);
    expect(result.byConfidence.map(g=>[g.label,g.stats.picks,g.stats.winrate]))
      .toEqual([["Moderado",30,.5],["Forte",1,1],["Muito forte",1,0],["Sem faixa",1,null]]);
    expect(result.rows[0]).toMatchObject({recordedProbability:.6496,probability:65});
    const projection=selects.find(s=>s.includes("inputs->probability1"))!;
    expect(projection).toContain("picked_team_id");
    expect(projection).toContain("recorded_at");
    expect(projection).not.toMatch(/(?:^|,)inputs(?:,|$)/);
  });
  it("inverts the frozen original team2 probability and preserves existing kind filters",async()=>{
    const result=await run(1);
    expect(result.rows[0]).toMatchObject({id:"opinion-030",pickedTeamName:"B",recordedProbability:.65,probability:65});
    const qualified=await run(0,"recorded_model");
    expect(qualified.totalRows).toBe(1);
    expect(qualified.byConfidence.map(g=>g.stats.picks)).toEqual([0,0,1,0]);
    expect(qualified.rows[0]!.basis).toBe("model");
  });
});
