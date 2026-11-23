import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
  authorized:vi.fn(),from:vi.fn(),sync:vi.fn(),live:vi.fn(),model:vi.fn(),
  ledger:vi.fn(),catalog:vi.fn(),settle:vi.fn(),reap:vi.fn(),titles:vi.fn(),
  managedAuth:vi.fn(),waitUntil:vi.fn(),early:vi.fn(),
}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=> (options:unknown)=>options}));
vi.mock("@/lib/cron-oidc.server",()=>({authorizedCronRequest:mocks.authorized}));
vi.mock("@/integrations/supabase/cron-auth",()=>({authenticateCronRequest:mocks.managedAuth}));
vi.mock("@/lib/worker-context",()=>({currentWaitUntil:mocks.waitUntil}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock("@/lib/providers/pandascore.server",()=>({syncPandascoreSchedule:mocks.sync}));
vi.mock("@/lib/providers/pandascore-live.server",()=>({refreshPandascoreLiveMatches:mocks.live}));
vi.mock("@/lib/engine/prediction-jobs.server",()=>({updatePredictionHistory:mocks.model}));
vi.mock("@/lib/providers/pandascore-titles.server",()=>({backfillPandascoreTournamentTitles:mocks.titles}));
vi.mock("@/lib/bot-winrate.server",()=>({refreshBotWinrate:mocks.ledger}));
vi.mock("@/lib/bot-catalog-ledger.server",()=>({refreshCatalogBotSignals:mocks.catalog}));
vi.mock("@/lib/settlement/settlement.server",()=>({settleOfficialRecords:mocks.settle,reapStaleSyncJobs:mocks.reap,
  settlePendingLedgers:mocks.early,mergeSettlementRuns:(a:any,b:any)=>({...a,...(b??{}),merged:true})}));
import {Route} from "@/routes/api/cron/pandascore";
import {Route as ManagedRoute} from "@/routes/api/public/jobs/cs2-sync";

type Handler=(args:{request:Request})=>Promise<Response>;
const post=(Route as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const managedPost=(ManagedRoute as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const updates:Array<{table:string;value:Record<string,any>}>=[];
let active=false;
let recentRuns:any[]=[];
/** Running rows seen by the heavy-queue recheck (the only `.limit(50)` read). */
let queueRows:any[]=[];
/** Last successful archive row (the only `.eq("status","success")` ordered read). */
let archiveRow:any=null;
function database(table:string){
  let ordered=false,lim=0,success=false;
  const chain:any={
    select:()=>chain,in:()=>chain,gte:()=>chain,insert:()=>chain,
    eq:(c:string,v:unknown)=>{if(c==="status"&&v==="success")success=true;return chain;},
    limit:(n:number)=>{lim=n;return chain;},
    order:()=>{ordered=true;return chain;},
    update:(value:Record<string,any>)=>{updates.push({table,value});return chain;},
    single:async()=>({data:{id:"job-1"},error:null}),
    then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(resolve({
      data:ordered&&success?(archiveRow?[archiveRow]:[]):ordered?recentRuns:lim===50?queueRows:active?[{id:"existing-job"}]:[],error:null})),
  };
  return chain;
}
const invoke=(mode:string,entrypoint:"oidc"|"managed")=>entrypoint==="oidc"
  ?post({request:new Request("https://app.invalid/api/cron/pandascore?mode="+mode,{method:"POST"})})
  :managedPost({request:new Request("https://app.invalid/api/public/jobs/cs2-sync",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({mode}),
  })});
// Final status update (phase breadcrumbs carry no status).
const log=()=>updates.filter(row=>row.table==="data_sync_logs"&&"status" in row.value).at(-1)?.value;

beforeEach(()=>{
  vi.resetAllMocks();updates.length=0;active=false;recentRuns=[];queueRows=[];archiveRow=null;
  mocks.authorized.mockResolvedValue(true);
  mocks.managedAuth.mockResolvedValue(null);
  mocks.waitUntil.mockReturnValue(null);
  mocks.from.mockImplementation(database);
  mocks.sync.mockResolvedValue({fetched:5,imported:4});
  mocks.live.mockResolvedValue({checked:5,updated:4,newlyFinished:0});
  mocks.model.mockResolvedValue({botLedgerReady:true,botLedgerIssue:null,
    skippedReason:"Amostra insuficiente.",enrichedModelEligible:false,
    enrichedModelReason:"FACEIT não configurada."});
  mocks.ledger.mockResolvedValue({enabled:true,added:0,settled:0,reviewed:0,reason:null});
  mocks.catalog.mockResolvedValue({added:0,settled:0,abstained:0,eligible:0});
  mocks.settle.mockResolvedValue({issues:[]});
});

describe.each(["oidc","managed"] as const)("PandaScore %s scheduled sync semantic outcomes",entrypoint=>{
  const run=(mode="full")=>invoke(mode,entrypoint);
  it("keeps optional model ineligibility distinct from failed operations",async()=>{
    const response=await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({status:"success",issues:[]});
    expect(log()).toMatchObject({status:"success",error_message:null});
    expect(mocks.ledger).not.toHaveBeenCalled();
  });
  it("reports isolated settlement failures as partial without losing the import",async()=>{
    mocks.settle.mockResolvedValue({issues:["palpites: gravação indisponível"]});
    const response=await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({status:"partial",fetched:5,imported:4,
      settlement:{issues:["palpites: gravação indisponível"]}});
    expect(log()).toMatchObject({status:"partial"});
    expect(log()?.error_message).toContain("palpites");
    expect(updates.find(row=>row.table==="data_sources")?.value)
      .toMatchObject({status:"connected",last_error:null});
  });
  it("reports a thrown reconciler failure in both response and audit log",async()=>{
    mocks.settle.mockRejectedValue(new Error("Liquidação indisponível"));
    const response=await run();
    expect(await response.json()).toMatchObject({status:"partial",settlement:null,
      settlementIssue:"Liquidação indisponível"});
    expect(log()).toMatchObject({status:"partial"});
    expect(log()?.error_message).toContain("Liquidação indisponível");
  });
  it.each(["model","ledger","catalog"] as const)("reports %s stage errors as partial",async stage=>{
    if(stage==="ledger")mocks.model.mockResolvedValue({botLedgerReady:false,botLedgerIssue:null});
    mocks[stage].mockRejectedValue(new Error(stage+" write failed"));
    const response=await run();
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.status).toBe("partial");
    expect(body.issues.join(" ")).toContain(stage+" write failed");
    expect(log()?.status).toBe("partial");
    expect(log()?.error_message).toContain(stage+" write failed");
    expect(mocks.settle).toHaveBeenCalledOnce();
  });
  it("reports a missing required ledger migration as partial",async()=>{
    mocks.model.mockResolvedValue({botLedgerReady:false,botLedgerIssue:null});
    mocks.ledger.mockResolvedValue({enabled:false,reason:"Migração ainda não aplicada."});
    expect(await (await run()).json()).toMatchObject({status:"partial",
      botLedgerIssue:"Migração ainda não aplicada."});
    expect(log()?.status).toBe("partial");
  });
  it("clears a recovered ledger failure after the independent retry succeeds",async()=>{
    mocks.model.mockResolvedValue({botLedgerReady:false,botLedgerIssue:"Temporary failure"});
    expect(await (await run()).json()).toMatchObject({status:"success",botLedgerIssue:null});
    expect(mocks.ledger).toHaveBeenCalledOnce();
  });
  it("also reports settlement failures on the live path without a model run",async()=>{
    mocks.settle.mockResolvedValue({issues:["previsões: banco indisponível"]});
    expect(await (await run("live")).json()).toMatchObject({status:"partial"});
    expect(mocks.model).not.toHaveBeenCalled();
    expect(log()?.status).toBe("partial");
  });
  it("preserves the already-running skip",async()=>{
    active=true;
    const response=await run();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({status:"skipped",reason:"already_running"});
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated requests before database access",async()=>{
    mocks.authorized.mockResolvedValue(false);
    mocks.managedAuth.mockResolvedValue(new Response("Unauthorized",{status:401}));
    expect((await run()).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

describe("early settlement survives a cancelled or failing provider step",()=>{
  it("settles pending ledgers before the provider fetch, even when it throws",async()=>{
    const order:string[]=[];
    mocks.early.mockImplementation(async()=>{order.push("settle");return {issues:[]};});
    mocks.live.mockImplementation(async()=>{order.push("live");throw new Error("provider timeout");});
    await invoke("live","oidc");
    expect(order).toEqual(["settle","live"]);
    expect(mocks.early).toHaveBeenCalledOnce();
  });
  it("an early settlement failure never blocks the sync itself, but is reported as partial",async()=>{
    mocks.early.mockRejectedValue(new Error("db down"));
    const response=await invoke("live","oidc");
    expect(response.status).toBe(200);
    expect(mocks.live).toHaveBeenCalledOnce();
    expect(mocks.settle).toHaveBeenCalledOnce();
    const body=await response.json();
    expect(body.status).toBe("partial");
    expect(body.issues.join(" ")).toContain("db down");
    expect(log()?.status).toBe("partial");
  });
});

describe("bounded backoff after repeated failures",()=>{
  const failed=(minAgo:number)=>({job_type:"scheduled_live",status:"error",
    started_at:new Date(Date.now()-minAgo*60_000).toISOString(),
    finished_at:new Date(Date.now()-(minAgo-1)*60_000).toISOString(),error_message:"Tempo limite"});
  it("skips without writing a log row after 3 recent consecutive failures",async()=>{
    recentRuns=[failed(2),failed(5),failed(8)];
    const response=await invoke("live","oidc");
    expect(response.status).toBe(202);
    const body=await response.json();
    expect(body).toMatchObject({status:"skipped",reason:"backoff",consecutiveFailures:3});
    expect(mocks.live).not.toHaveBeenCalled();
    expect(mocks.early).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
  it("retries once the backoff window elapsed",async()=>{
    recentRuns=[failed(30),failed(33),failed(36)];
    expect((await invoke("live","oidc")).status).toBe(200);
    expect(mocks.live).toHaveBeenCalledOnce();
  });
  it("logs the merged early + final settlement counts",async()=>{
    mocks.early.mockResolvedValue({issues:[],opinionsSettled:1});
    const body=await (await invoke("live","oidc")).json();
    expect(body.settlement).toMatchObject({merged:true});
  });
});

describe("scheduled sync entrypoint contracts",()=>{
  it.each(["history_daily","history_2026","history_cs2"])("keeps OIDC backup support for %s",async mode=>{
    expect((await invoke(mode,"oidc")).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledWith(mode);
    expect(log()?.details.mode).toBe(mode);
  });
  it.each(["{}",'{"mode":"history_daily"}',"invalid JSON"])(
    "rejects malformed managed requests before starting the shared runner: %s",async body=>{
      const response=await managedPost({request:new Request("https://app.invalid/api/public/jobs/cs2-sync",{
        method:"POST",headers:{"content-type":"application/json"},body,
      })});
      expect(response.status).toBe(400);
      expect(mocks.from).not.toHaveBeenCalled();
      expect(mocks.sync).not.toHaveBeenCalled();
      expect(mocks.waitUntil).not.toHaveBeenCalled();
    },
  );
  it("passes the original managed request to authentication before reading its body",async()=>{
    const request=new Request("https://app.invalid/api/public/jobs/cs2-sync",{
      method:"POST",headers:{Authorization:"Bearer test-only-managed-token"},body:"invalid JSON",
    });
    mocks.managedAuth.mockResolvedValue(new Response("Unauthorized",{status:401}));
    const response=await managedPost({request});
    expect(response.status).toBe(401);
    expect(mocks.managedAuth).toHaveBeenCalledWith(request);
    expect(request.bodyUsed).toBe(false);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("returns accepted promptly through waitUntil while the shared job still records partial",async()=>{
    let finishLive!:(value:unknown)=>void;
    mocks.live.mockReturnValue(new Promise(resolve=>{finishLive=resolve;}));
    mocks.settle.mockResolvedValue({issues:["palpites: gravação indisponível"]});
    const background:Promise<unknown>[]=[];
    mocks.waitUntil.mockReturnValue((promise:Promise<unknown>)=>{background.push(promise);});
    const response=await invoke("live","managed");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({status:"accepted",mode:"live"});
    expect(background).toHaveLength(1);
    expect(log()).toBeUndefined();
    finishLive({checked:5,updated:4,newlyFinished:0});
    await background[0];
    expect(log()).toMatchObject({status:"partial"});
    expect(log()?.error_message).toContain("palpites");
    expect(updates.find(row=>row.table==="data_sources")?.value)
      .toMatchObject({status:"connected",last_error:null});
    expect(JSON.stringify(updates)).not.toContain("test-only-managed-token");
  });
});

describe("live run stays short; feed guard ignores settlement",()=>{
  it("live mode never runs bot-pick creation or Polymarket signal capture",async()=>{
    mocks.model.mockResolvedValue({botLedgerReady:false});
    await invoke("live","oidc");
    expect(mocks.ledger).not.toHaveBeenCalled();
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.settle).toHaveBeenCalledOnce();
  });
  it("a live run with a just-finished match leaves the model refresh to the full sync and still records",async()=>{
    mocks.live.mockResolvedValue({checked:5,updated:4,newlyFinished:2});
    expect(await (await invoke("live","oidc")).json()).toMatchObject({status:"success"});
    expect(mocks.model).not.toHaveBeenCalled();
    expect(mocks.settle).toHaveBeenCalledOnce();
    expect(log()?.details.deferred).toEqual([]);
  });
  it("only the full and history modes run the model refresh",async()=>{
    const {wantsModelRefresh}=await import("@/lib/scheduled-sync.server");
    expect(wantsModelRefresh("live",5)).toBe(false);
    expect(wantsModelRefresh("rosters",5)).toBe(false);
    expect(wantsModelRefresh("full",0)).toBe(true);
    expect(wantsModelRefresh("history_daily",0)).toBe(true);
    expect(wantsModelRefresh("history_cs2",0)).toBe(false);
    expect(wantsModelRefresh("history_cs2",3)).toBe(true);
    expect(wantsModelRefresh("history_2026",3)).toBe(true);
  });
  it("defers remaining stages past the time budget and logs partial, not success",async()=>{
    mocks.waitUntil.mockReturnValue(null);
    const {runScheduledSync}=await import("@/lib/scheduled-sync.server");
    mocks.sync.mockImplementation(async()=>{await new Promise(r=>setTimeout(r,30));return {fetched:1,imported:1};});
    const body=await (await runScheduledSync("full",{budgetMs:5})).json();
    expect(body.status).toBe("partial");
    expect(body.issues.join(" ")).toContain("Adiado por limite de tempo");
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(log()?.details.deferred.length).toBeGreaterThan(0);
  });
  it("writes phase breadcrumbs so an interrupted row shows where it stopped",async()=>{
    await invoke("live","oidc");
    const phases=updates.filter(u=>u.table==="data_sync_logs"&&!("status" in u.value)).map(u=>u.value.details.phase);
    expect(phases).toEqual(expect.arrayContaining(["liquidação inicial","atualização ao vivo"]));
  });
});

describe("heavy-job queue and finished archives (DB incident 2026-11-09)",()=>{
  it("a finished archive returns before any settlement, sync or log row",async()=>{
    archiveRow={details:{historyExhausted:true,historyPage:57,historyBoundaryConfirmed:true}};
    for(const mode of ["history_2026","history_cs2"]){
      const response=await invoke(mode,"oidc");
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({status:"skipped",reason:"archive_exhausted",mode});
    }
    expect(mocks.early).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
  it("an archive still in progress (or the legacy page-1 recheck) runs normally",async()=>{
    archiveRow={details:{historyExhausted:false,historyPage:3}};
    expect((await invoke("history_2026","oidc")).status).toBe(200);
    archiveRow={details:{historyExhausted:true,historyPage:1,historySourceRows:100}};
    expect((await invoke("history_cs2","oidc")).status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledTimes(2);
  });
  it("a full sync yields to a running settlement: own row closed as skipped, nothing else runs",async()=>{
    queueRows=[{id:"settle-1",job_type:"scheduled_settlement",status:"running",started_at:new Date(Date.now()-5_000).toISOString()}];
    const response=await invoke("full","oidc");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({status:"skipped",reason:"queued",detail:"fila: liquidação em andamento"});
    expect(log()).toMatchObject({status:"skipped",error_message:"fila: liquidação em andamento"});
    expect(mocks.early).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });
  it("the live sync is never held back by a settlement or research run",async()=>{
    queueRows=[{id:"settle-1",job_type:"scheduled_settlement",status:"running",started_at:new Date(Date.now()-5_000).toISOString()},
      {id:"res-1",job_type:"scheduled_research",status:"running",started_at:new Date(Date.now()-5_000).toISOString()}];
    expect((await invoke("live","oidc")).status).toBe(200);
    expect(mocks.live).toHaveBeenCalledOnce();
  });
  it("two feed calls arriving together (GitHub + managed): the newer one skips as already_running",async()=>{
    queueRows=[{id:"job-0",job_type:"scheduled_live",status:"running",started_at:new Date(Date.now()-60_000).toISOString()}];
    const response=await invoke("live","managed");
    expect(response.status).toBe(202); // inline (no waitUntil in this test)
    expect(await response.json()).toEqual({status:"skipped",reason:"already_running",detail:"fila: sincronização ao vivo em andamento"});
    expect(mocks.live).not.toHaveBeenCalled();
  });
});
