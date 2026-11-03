import {describe,expect,it} from "vitest";
import {assessFaceit,assessFixtureFreshness,assessJob,assessOddsFeed,assessSettlementBacklog,
  consecutiveFailures,cronBackoff,sanitizeIssue,worstState,type RunRow} from "./integration-health";

const NOW=Date.parse("2026-11-03T09:30:00Z");
const ago=(min:number)=>new Date(NOW-min*60_000).toISOString();
const run=(status:string,minAgo:number,err:string|null=null):RunRow=>({job_type:"scheduled_live",status,
  started_at:ago(minAgo),finished_at:status==="running"?null:ago(minAgo-1),error_message:err});

describe("cron failure streak and backoff",()=>{
  it("counts only consecutive errors from the newest attempt, ignoring running rows",()=>{
    expect(consecutiveFailures([run("running",1),run("error",5),run("error",10),run("success",15),run("error",20)])).toBe(2);
    expect(consecutiveFailures([run("partial",5),run("error",10)])).toBe(0);
  });
  it("allows runs below the threshold",()=>{
    expect(cronBackoff([run("error",1),run("error",4)],NOW).allowed).toBe(true);
  });
  it("waits 10 min after 3 failures, doubling up to a 30 min cap",()=>{
    const three=[run("error",3),run("error",6),run("error",9)];
    const b3=cronBackoff(three,NOW);
    expect(b3.allowed).toBe(false);
    expect(Date.parse(b3.nextAttemptAt!)-Date.parse(ago(2))).toBe(10*60_000);
    const six=[1,2,3,4,5,6].map(i=>run("error",i*3));
    const b6=cronBackoff(six,NOW);
    expect(Date.parse(b6.nextAttemptAt!)-Date.parse(ago(2))).toBe(30*60_000);
  });
  it("lets the job retry once the delay elapsed",()=>{
    expect(cronBackoff([run("error",40),run("error",43),run("error",46)],NOW).allowed).toBe(true);
  });
});

describe("job health",()=>{
  it("reports down after repeated timeouts with the last success time",()=>{
    const rows=[run("error",3,"Tempo limite"),run("error",25),run("error",50),run("success",420)];
    const h=assessJob({id:"live",label:"Ao vivo",rows,expectedEveryMs:3*60_000,now:NOW});
    expect(h.state).toBe("down");
    expect(h.consecutiveFailures).toBe(3);
    expect(h.lastSuccessAt).toBe(ago(419));
    expect(h.summary).toContain("sem sucesso há 419 min");
  });
  it("flags a run stuck in running for more than 10 minutes",()=>{
    const rows=[run("running",15),run("success",18)];
    expect(assessJob({id:"x",label:"x",rows,expectedEveryMs:15*60_000,now:NOW}).state).toBe("degraded");
  });
  it("does not mislabel a partial run as the last successful execution",()=>{
    const rows=[run("partial",2),run("success",30)];
    const h=assessJob({id:"scheduled_settlement",label:"Settlement",rows,expectedEveryMs:5*60_000,now:NOW,backoff:null});
    expect(h.state).toBe("degraded");
    expect(h.lastSuccessAt).toBe(ago(29));
    expect(assessJob({id:"scheduled_settlement",label:"Settlement",rows:[run("partial",2)],
      expectedEveryMs:5*60_000,now:NOW,backoff:null}).lastSuccessAt).toBeNull();
  });
  it("treats a partial run as degraded, not ok",()=>{
    expect(assessJob({id:"x",label:"x",rows:[run("partial",2)],expectedEveryMs:15*60_000,now:NOW}).state).toBe("degraded");
  });
  it("is ok when the last run succeeded on time",()=>{
    expect(assessJob({id:"x",label:"x",rows:[run("success",2)],expectedEveryMs:3*60_000,now:NOW}).state).toBe("ok");
  });
  it("tracks dedicated settlement independently even when live sync is healthy",()=>{
    const live=assessJob({id:"scheduled_live",label:"Live",rows:[run("success",2)],expectedEveryMs:5*60_000,now:NOW});
    const settlement=assessJob({id:"scheduled_settlement",label:"Settlement",
      rows:[{...run("success",23),job_type:"scheduled_settlement"}],expectedEveryMs:5*60_000,now:NOW,backoff:null});
    expect(live.state).toBe("ok");
    expect(settlement.state).toBe("degraded");
    expect(settlement.summary).toContain("Atualização mais lenta");
  });
  it("is waiting when nothing ever ran",()=>{
    expect(assessJob({id:"x",label:"x",rows:[],expectedEveryMs:60_000,now:NOW}).state).toBe("waiting");
  });
});

describe("data freshness, settlement, FACEIT and odds",()=>{
  it("flags upcoming games past kickoff that were not re-checked and stale live games",()=>{
    const h=assessFixtureFreshness([
      {status:"upcoming",scheduled_at:ago(60),fetched_at:ago(90),live_updated_at:null},
      {status:"live",scheduled_at:ago(60),fetched_at:ago(40),live_updated_at:ago(30)},
      {status:"upcoming",scheduled_at:ago(-60),fetched_at:ago(90),live_updated_at:null},
    ],NOW);
    expect(h.state).toBe("degraded");
    expect(h.summary).toContain("1 já deveriam");
    expect(h.summary).toContain("1 ao vivo");
  });
  it("settlement is late when an official result waits more than 2h",()=>{
    expect(assessSettlementBacklog([ago(10)],NOW).state).toBe("ok");
    expect(assessSettlementBacklog([ago(45)],NOW).state).toBe("degraded");
    expect(assessSettlementBacklog([ago(180)],NOW).state).toBe("down");
    expect(assessSettlementBacklog([],NOW).state).toBe("ok");
  });
  it("FACEIT with an authenticated key but zero verified identities is 'no_data', never ok",()=>{
    const h=assessFaceit({configured:true,authenticated:true,probeAt:ago(5),verifiedLinks:0,
      pendingCandidates:9,snapshots:0,webhookEvents:0,lastWebhookAt:null});
    expect(h.state).toBe("no_data");
    expect(h.summary).toContain("0 identidades verificadas");
    expect(assessFaceit({configured:false,authenticated:null,probeAt:null,verifiedLinks:0,
      pendingCandidates:0,snapshots:0,webhookEvents:0,lastWebhookAt:null}).state).toBe("not_connected");
    expect(assessFaceit({configured:true,authenticated:false,probeAt:null,verifiedLinks:3,
      pendingCandidates:0,snapshots:3,webhookEvents:0,lastWebhookAt:null}).state).toBe("down");
  });
  it("odds feed down when the catalog failed",()=>{
    expect(assessOddsFeed({ok:false,checkedAt:ago(1),markets:0,issue:"HTTP 503"}).state).toBe("down");
    expect(assessOddsFeed({ok:true,checkedAt:ago(1),markets:0,issue:null}).state).toBe("no_data");
  });
  it("worst state wins",()=>{
    const ok=assessOddsFeed({ok:true,checkedAt:ago(1),markets:3,issue:null});
    const down=assessSettlementBacklog([ago(300)],NOW);
    expect(worstState([ok,down])).toBe("down");
  });
});

describe("issue sanitizing",()=>{
  it("never leaks bearer tokens, query strings or long secrets",()=>{
    const s=sanitizeIssue("Bearer abc.def-123 failed at https://api.x.com/p?token=SECRET key=zzz "+"a".repeat(40))!;
    expect(s).not.toContain("abc.def-123");
    expect(s).not.toContain("SECRET");
    expect(s).not.toContain("zzz");
    expect(s).not.toContain("a".repeat(40));
    expect(sanitizeIssue(null)).toBeNull();
  });
});
