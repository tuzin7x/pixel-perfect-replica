import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterAll,beforeAll,describe,expect,it} from "vitest";

// Run the checked-in shell with a fake curl. No real credentials or network.
const workflow=readFileSync(path.resolve(".github/workflows/cs2-sync.yml"),"utf8");
const script=workflow.split("        run: |\n")[1]!.split("\n")
  .map(line=>line.replace(/^          /,"")).join("\n");
let bin:string;
beforeAll(()=>{
  bin=mkdtempSync(path.join(tmpdir(),"cs2-workflow-test-"));
  writeFileSync(path.join(bin,"curl"),`#!/usr/bin/env bash
case "$*" in
  *audience=cs2-intelligence-cron-v1*) printf '%s' '{"value":"test-oidc-token-do-not-print"}' ;;
  *) printf '%s' "$CS2_TEST_RESPONSE" ;;
esac
`,{mode:0o755});
});
afterAll(()=>rmSync(bin,{recursive:true,force:true}));
function execute(response:string){
  return spawnSync("bash",["-c",script],{encoding:"utf8",env:{
    PATH:bin+path.delimiter+process.env.PATH,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN:"test-request-token-do-not-print",
    ACTIONS_ID_TOKEN_REQUEST_URL:"https://oidc.invalid/request?x=1",
    CS2_SYNC_BASE_URL:"https://app.invalid",SCHEDULE:"",REQUESTED_MODE:"full",
    GITHUB_EVENT_NAME:"workflow_dispatch",CS2_TEST_RESPONSE:response,
  }});
}
describe.skipIf(process.platform==="win32")("PandaScore scheduled workflow response validation",()=>{
  it.each([
    '{"status":"success"}',
    '{"status":"skipped","reason":"already_running"}',
    // Heavy-job queue and finished archive (DB incident 2026-11-09): no work done, not a failure.
    '{"status":"skipped","reason":"queued","detail":"fila: liquidação em andamento"}',
    '{"status":"skipped","reason":"archive_exhausted","mode":"history_2026"}',
  ])("accepts a completed sync or known concurrency skip: %s",response=>{
    const result=execute(response);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Sync request finished");
  });
  it.each([
    '{"status":"partial","issues":["private provider payload"]}',
    '{"status":"error"}',
    '{"status":"skipped","reason":"unknown"}',
    '{}','[]','not JSON',
  ])("fails semantic or malformed outcomes despite a successful HTTP call: %s",response=>{
    const result=execute(response);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("::error::CS2 sync incomplete");
    expect(result.stdout+result.stderr).not.toContain("private provider payload");
    expect(result.stdout+result.stderr).not.toContain("test-oidc-token-do-not-print");
    expect(result.stdout+result.stderr).not.toContain("test-request-token-do-not-print");
  });
});

describe.skipIf(process.platform==="win32")("manual repeat",()=>{
  it("runs N consecutive calls on workflow_dispatch and caps at 20",()=>{
    const result=spawnSync("bash",["-c",script.replaceAll("sleep 3","true")],{encoding:"utf8",env:{
      PATH:bin+path.delimiter+process.env.PATH,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN:"t",ACTIONS_ID_TOKEN_REQUEST_URL:"https://oidc.invalid/request?x=1",
      CS2_SYNC_BASE_URL:"https://app.invalid",SCHEDULE:"",REQUESTED_MODE:"history_cs2",REQUESTED_REPEAT:"3",
      GITHUB_EVENT_NAME:"workflow_dispatch",CS2_TEST_RESPONSE:'{"status":"success"}',
    }});
    expect(result.status).toBe(0);
    expect(result.stdout.match(/Sync request finished \(history_cs2\)/g)?.length).toBe(3);
  });
});
