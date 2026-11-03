import {beforeEach,describe,expect,it,vi} from "vitest";
import {staleJobsByType,WORKER_JOB_STALE_MS,STALE_JOB_MS} from "./engine/settlement";

const mocks=vi.hoisted(()=>({from:vi.fn(),reap:vi.fn(),settle:vi.fn(),managedAuth:vi.fn()}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=>(options:unknown)=>options}));
vi.mock("@/integrations/supabase/cron-auth",()=>({authenticateCronRequest:mocks.managedAuth}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock("./settlement.server",()=>({reapStaleSyncJobs:mocks.reap,settlePendingLedgers:mocks.settle}));
vi.mock("@/lib/settlement.server",()=>({reapStaleSyncJobs:mocks.reap,settlePendingLedgers:mocks.settle}));
import {runScheduledSettlement,SETTLEMENT_BUDGET_MS,SETTLEMENT_BACKGROUND_BUDGET_MS,SETTLEMENT_WATCHDOG_MESSAGE} from "./scheduled-settlement.server";
import {Route} from "@/routes/api/public/jobs/settle";
import {consecutiveFailures} from "./engine/integration-health";

type Handler=(args:{request:Request})=>Promise<Response>;
const post=(Route as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;

/** Minimal in-memory data_sync_logs: enough filtering to exercise the lease for real. */
type Row={id:string;job_type:string;status:string;started_at:string;[k:string]:unknown};
let rows:Row[]=[];let seq=0;
const failNext={select:false,insert:false};
/** Hold the first N lease checks until all N arrived: forces the check-then-insert race. */
let barrier:{n:number;waiting:(()=>void)[]}|null=null;
function table(){
  const filters:((r:Row)=>boolean)[]=[];let patch:Record<string,unknown>|null=null;let inserted:Row|null=null;
  const chain:any={
    select:()=>chain,order:()=>chain,limit:()=>chain,
    eq:(k:string,v:unknown)=>{filters.push(r=>r[k]===v);return chain;},
    gte:(k:string,v:string)=>{filters.push(r=>String(r[k])>=v);return chain;},
    insert:(v:any)=>{if(failNext.insert){failNext.insert=false;return chain;}
      inserted={id:"job"+(++seq),...v};rows.push(inserted!);return chain;},
    update:(v:any)=>{patch=v;return chain;},
    single:async()=>({data:inserted?{id:inserted.id}:null,error:inserted?null:{message:"insert failed"}}),
    then:(resolve:(v:unknown)=>unknown)=>{
      const match=rows.filter(r=>filters.every(f=>f(r)));
      if(patch){for(const r of match)Object.assign(r,patch);return Promise.resolve(resolve({data:null,error:null}));}
      if(failNext.select){failNext.select=false;return Promise.resolve(resolve({data:null,error:{message:"db"}}));}
      const answer=()=>resolve({data:[...rows.filter(r=>filters.every(f=>f(r)))]
        .sort((a,b)=>a.started_at.localeCompare(b.started_at)),error:null});
      if(barrier&&barrier.n>0){
        const b=barrier;b.n--;
        return new Promise(res=>{b.waiting.push(()=>res(answer()));if(b.n===0)b.waiting.splice(0).forEach(f=>f());});
      }
      return Promise.resolve(answer());
    },
  };
  return chain;
}
const run=(over:Partial<any>={})=>({predictionsResolved:0,predictionsSkipped:{},botPicksSettled:0,
  catalogSettled:0,staleJobsClosed:0,opinionsRecorded:0,opinionsSettled:0,analysesSnapshotted:0,issues:[],...over});
const req=(body:string)=>new Request("https://app.invalid/api/public/jobs/settle",{method:"POST",
  headers:{"content-type":"application/json"},body});
const last=()=>rows.at(-1)!;

beforeEach(()=>{
  vi.resetAllMocks();rows=[];seq=0;barrier=null;failNext.select=false;failNext.insert=false;
  mocks.from.mockImplementation(table);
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
  const T=Date.parse("2026-11-03T14:20:00Z");
  it("fast run: success only when every step ran, budget anchored on request arrival",async()=>{
    mocks.settle.mockResolvedValue(run({opinionsSettled:3,botPicksSettled:1}));
    const r=await runScheduledSettlement(()=>T+3_000,{receivedAt:T});
    expect(r).toMatchObject({status:"success",settled:4});
    // Production case: the handler reached the insert ~3s after arrival.
    // The deadline must count from arrival, not from the insert.
    expect(mocks.settle).toHaveBeenCalledWith(expect.anything(),{deadline:T+SETTLEMENT_BUDGET_MS});
    expect(last()).toMatchObject({job_type:"scheduled_settlement",status:"success",items_upserted:4,error_message:null});
    expect(last().details).toMatchObject({claimDelayMs:3_000,run:"inline"});
    expect(last().finished_at).toBeTruthy();
  });
  it("logs partial when a step failed or was deferred by the time budget",async()=>{
    mocks.settle.mockResolvedValue(run({issues:["previsões: adiado por limite de tempo; continua na próxima execução"]}));
    expect((await runScheduledSettlement()).status).toBe("partial");
    expect(last()).toMatchObject({status:"partial"});
    expect(String(last().error_message)).toContain("adiado");
  });
  it("DB error inside settlement: logs error, never success",async()=>{
    mocks.settle.mockRejectedValue(new Error("db down"));
    expect(await runScheduledSettlement()).toEqual({status:"error",message:"db down"});
    expect(last()).toMatchObject({status:"error",error_message:"db down"});
  });
  it("DB error on the lease check: no row, explicit error",async()=>{
    failNext.select=true;
    expect((await runScheduledSettlement()).status).toBe("error");
    expect(rows).toHaveLength(0);
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it("DB error on insert: explicit error, nothing settled",async()=>{
    failNext.insert=true;
    expect(await runScheduledSettlement()).toEqual({status:"error",message:"Falha ao registrar a liquidação."});
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it("hung step: the watchdog closes the row as error instead of leaving it running",async()=>{
    mocks.settle.mockReturnValue(new Promise(()=>undefined));
    const r=await runScheduledSettlement(undefined,{hardStopMs:20});
    expect(r).toEqual({status:"error",message:SETTLEMENT_WATCHDOG_MESSAGE});
    expect(last()).toMatchObject({status:"error",error_message:SETTLEMENT_WATCHDOG_MESSAGE});
    expect(rows.filter(x=>x.status==="running")).toHaveLength(0);
  });
  it("skips without a new row while another run holds the lease",async()=>{
    rows.push({id:"other",job_type:"scheduled_settlement",status:"running",started_at:new Date(Date.now()-5_000).toISOString()});
    expect(await runScheduledSettlement()).toEqual({status:"skipped",reason:"already_running"});
    expect(rows).toHaveLength(1);
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it("an interrupted run older than the lease does not block the retry",async()=>{
    rows.push({id:"dead",job_type:"scheduled_settlement",status:"running",started_at:new Date(Date.now()-3*60_000).toISOString()});
    mocks.settle.mockResolvedValue(run({opinionsSettled:1}));
    expect((await runScheduledSettlement()).status).toBe("success");
  });
  it("overlapping cron calls: exactly one settles, the other marks itself skipped",async()=>{
    let release!:()=>void;
    mocks.settle.mockImplementation(()=>new Promise(r=>{release=()=>r(run({opinionsSettled:1}));}));
    barrier={n:2,waiting:[]}; // both runs pass the first check before either inserts
    const a=runScheduledSettlement(()=>T,{receivedAt:T});
    const b=runScheduledSettlement(()=>T,{receivedAt:T}); // same instant: check-then-insert race
    await new Promise(r=>setTimeout(r,50));console.log('DBG',JSON.stringify(barrierconsole.log('DBG',JSON.stringify(rows),&{n:barrier.n,w:barrier.waiting.length}),mocks.from.mock.calls.length, await Promise.race([a,new Promise(r=>setTimeout(()=>r('pending'),10))]));
    await vi.waitFor(()=>expect(mocks.settle).toHaveBeenCalled());
    await new Promise(r=>setTimeout(r,10));
    release();
    const out=await Promise.all([a,b]);
    expect(mocks.settle).toHaveBeenCalledTimes(1);
    expect(out.map(o=>o.status).sort()).toEqual(["skipped","success"]);
    expect(rows.map(x=>x.status).sort()).toEqual(["skipped","success"]);
  });
  it("skipped rows neither count as failures nor hide an error streak",()=>{
    const at=(m:number)=>new Date(T-m*60_000).toISOString();
    expect(consecutiveFailures([
      {status:"skipped",started_at:at(1)},{status:"error",started_at:at(5)},{status:"error",started_at:at(10)},
      {status:"success",started_at:at(15)},
    ] as any)).toBe(2);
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
  it("without waitUntil (local): replies with the real outcome inline",async()=>{
    mocks.settle.mockResolvedValue(run({opinionsSettled:2}));
    const res=await post({request:req('{"scope":"ledgers"}')});
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({status:"success",settled:2});
  });
  it("returns 500 on failure so the scheduler history shows it",async()=>{
    mocks.settle.mockRejectedValue(new Error("x"));
    expect((await post({request:req('{"scope":"ledgers"}')})).status).toBe(500);
  });
  it("with waitUntil: replies 202 before touching the database, then finishes in background",async()=>{
    const pending:Promise<unknown>[]=[];
    mocks.settle.mockResolvedValue(run({opinionsSettled:1}));
    const request=Object.assign(req('{"scope":"ledgers"}'),{waitUntil:(p:Promise<unknown>)=>{pending.push(p);}});
    const res=await post({request});
    expect(res.status).toBe(202);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(last()).toMatchObject({status:"success",items_upserted:1});
    expect(last().details).toMatchObject({run:"background",budgetMs:SETTLEMENT_BACKGROUND_BUDGET_MS});
  });
});
