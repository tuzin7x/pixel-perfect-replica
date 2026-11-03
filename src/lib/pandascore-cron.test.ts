import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
  authorized:vi.fn(),from:vi.fn(),sync:vi.fn(),live:vi.fn(),model:vi.fn(),
  ledger:vi.fn(),catalog:vi.fn(),settle:vi.fn(),reap:vi.fn(),titles:vi.fn(),
}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=> (options:unknown)=>options}));
vi.mock("@/lib/cron-oidc.server",()=>({authorizedCronRequest:mocks.authorized}));
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock("@/lib/providers/pandascore.server",()=>({syncPandascoreSchedule:mocks.sync}));
vi.mock("@/lib/providers/pandascore-live.server",()=>({refreshPandascoreLiveMatches:mocks.live}));
vi.mock("@/lib/engine/prediction-jobs.server",()=>({updatePredictionHistory:mocks.model}));
vi.mock("@/lib/providers/pandascore-titles.server",()=>({backfillPandascoreTournamentTitles:mocks.titles}));
vi.mock("@/lib/bot-winrate.server",()=>({refreshBotWinrate:mocks.ledger}));
vi.mock("@/lib/bot-catalog-ledger.server",()=>({refreshCatalogBotSignals:mocks.catalog}));
vi.mock("@/lib/settlement.server",()=>({settleOfficialRecords:mocks.settle,reapStaleSyncJobs:mocks.reap}));
import {Route} from "@/routes/api/cron/pandascore";

type Handler=(args:{request:Request})=>Promise<Response>;
const post=(Route as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const updates:Array<{table:string;value:Record<string,any>}>=[];
let active=false;
function database(table:string){
  const chain:any={
    select:()=>chain,eq:()=>chain,gte:()=>chain,limit:()=>chain,insert:()=>chain,
    update:(value:Record<string,any>)=>{updates.push({table,value});return chain;},
    single:async()=>({data:{id:"job-1"},error:null}),
    then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(resolve({data:active?[{id:"existing-job"}]:[],error:null})),
  };
  return chain;
}
const run=(mode="full")=>post({request:new Request("https://app.invalid/api/cron/pandascore?mode="+mode,{method:"POST"})});
const log=()=>updates.find(row=>row.table==="data_sync_logs")?.value;

beforeEach(()=>{
  vi.resetAllMocks();updates.length=0;active=false;
  mocks.authorized.mockResolvedValue(true);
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

describe("PandaScore cron semantic outcomes",()=>{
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
    expect((await run()).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
