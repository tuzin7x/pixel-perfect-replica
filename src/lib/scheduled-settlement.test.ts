import {beforeEach,describe,expect,it,vi} from "vitest";
import {staleJobsByType,WORKER_JOB_STALE_MS,STALE_JOB_MS} from "./engine/settlement";

const mocks=vi.hoisted(()=>({from:vi.fn(),reap:vi.fn(),settle:vi.fn(),managedAuth:vi.fn()}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=>(options:unknown)=>options}));
vi.mock("@/integrations/supabase/cron-auth",()=>({authenticateCronRequest:mocks.managedAuth}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock("./settlement.server",()=>({reapStaleSyncJobs:mocks.reap,settlePendingLedgers:mocks.settle}));
vi.mock("@/lib/settlement.server",()=>({reapStaleSyncJobs:mocks.reap,settlePendingLedgers:mocks.settle}));
import {runScheduledSettlement,SETTLEMENT_BUDGET_MS} from "./scheduled-settlement.server";
import {Route} from "@/routes/api/public/jobs/settle";

type Handler=(args:{request:Request})=>Promise<Response>;
const post=(Route as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const inserts:any[]=[];const updates:any[]=[];
let active=false;
function database(){
  let inserting=false;
  const chain:any={
    select:()=>chain,eq:()=>chain,gte:()=>chain,limit:()=>chain,
    insert:(v:any)=>{inserts.push(v);inserting=true;return chain;},
    update:(v:any)=>{updates.push(v);return chain;},
    single:async()=>({data:inserting?{id:"job"}:null,error:null}),
    then:(resolve:(v:unknown)=>unknown)=>Promise.resolve(resolve({data:active?[{id:"other"}]:[],error:null})),
  };
  return chain;
}
const run=(over:Partial<any>={})=>({predictionsResolved:0,predictionsSkipped:{},botPicksSettled:0,
  catalogSettled:0,staleJobsClosed:0,opinionsRecorded:0,opinionsSettled:0,analysesSnapshotted:0,issues:[],...over});
const req=(body:string)=>new Request("https://app.invalid/api/public/jobs/settle",{method:"POST",
  headers:{"content-type":"application/json"},body});

beforeEach(()=>{
  vi.resetAllMocks();inserts.length=0;updates.length=0;active=false;
  mocks.from.mockImplementation(database);
  mocks.reap.mockResolvedValue(0);
  mocks.managedAuth.mockResolvedValue(null);
});

describe("worker-bound stale jobs",()=>{
  const now=Date.parse("2026-11-03T12:00:00Z");
  const at=(ms:number)=>new Date(now-ms).toISOString();
  it("closes a scheduled_live row after 3 minutes, not 20",()=>{
    const out=staleJobsByType([
      {id:"live",status:"running",job_type:"scheduled_live",started_at:at(WORKER_JOB_STALE_MS+1)},
      {id:"fresh",status:"running",job_type:"scheduled_live",started_at:at(60_000)},
      {id:"done",status:"success",job_type:"scheduled_live",started_at:at(STALE_JOB_MS*2)},
    ],now);
    expect(out.map(r=>r.id)).toEqual(["live"]);
    expect(out[0]!.message).toContain("3 minutos");
  });
  it("keeps the 20-minute rule for long non-worker jobs",()=>{
    const rows=[{id:"bf",status:"running",job_type:"roster_discovery",started_at:at(10*60_000)}];
    expect(staleJobsByType(rows,now)).toEqual([]);
    expect(staleJobsByType(rows,now+11*60_000).map(r=>r.id)).toEqual(["bf"]);
  });
});

describe("independent scheduled settlement",()=>{
  it("settles inline within the budget and logs success only when every step ran",async()=>{
    mocks.settle.mockResolvedValue(run({opinionsSettled:3,botPicksSettled:1}));
    const r=await runScheduledSettlement(()=>1_000);
    expect(r).toMatchObject({status:"success",settled:4});
    expect(mocks.settle).toHaveBeenCalledWith(expect.anything(),{deadline:1_000+SETTLEMENT_BUDGET_MS});
    expect(inserts[0]).toMatchObject({job_type:"scheduled_settlement",status:"running"});
    expect(updates.at(-1)).toMatchObject({status:"success",items_upserted:4,error_message:null});
  });
  it("logs partial when a step failed or was deferred by the time budget",async()=>{
    mocks.settle.mockResolvedValue(run({issues:["previsões: adiado por limite de tempo; continua na próxima execução"]}));
    const r=await runScheduledSettlement();
    expect(r.status).toBe("partial");
    expect(updates.at(-1)).toMatchObject({status:"partial"});
    expect(updates.at(-1).error_message).toContain("adiado");
  });
  it("logs error (never success) when the reconciler throws",async()=>{
    mocks.settle.mockRejectedValue(new Error("db down"));
    const r=await runScheduledSettlement();
    expect(r).toEqual({status:"error",message:"db down"});
    expect(updates.at(-1)).toMatchObject({status:"error",error_message:"db down"});
  });
  it("skips without a new row while another run holds the lease",async()=>{
    active=true;
    expect(await runScheduledSettlement()).toEqual({status:"skipped",reason:"already_running"});
    expect(inserts).toHaveLength(0);
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it("reaps interrupted rows before checking the lease",async()=>{
    mocks.settle.mockResolvedValue(run());
    await runScheduledSettlement();
    expect(mocks.reap).toHaveBeenCalledOnce();
  });
});

describe("settle route",()=>{
  it("rejects unauthenticated calls before any database access",async()=>{
    mocks.managedAuth.mockResolvedValue(new Response("Unauthorized",{status:401}));
    expect((await post({request:req('{"scope":"ledgers"}')})).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each(["{}",'{"scope":"all"}',"nope"])("rejects malformed body %s",async body=>{
    expect((await post({request:req(body)})).status).toBe(400);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("replies with the real outcome after finishing inline",async()=>{
    mocks.settle.mockResolvedValue(run({opinionsSettled:2}));
    const res=await post({request:req('{"scope":"ledgers"}')});
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({status:"success",settled:2});
  });
  it("returns 500 on failure so the scheduler history shows it",async()=>{
    mocks.settle.mockRejectedValue(new Error("x"));
    expect((await post({request:req('{"scope":"ledgers"}')})).status).toBe(500);
  });
});
