import { describe, expect, it, vi, afterEach } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  authorizedCronRequest, matchesGithubCronClaims, verifyGithubCronJwt, CRON_AUDIENCE,
} from "./cron-oidc.server";

const now = Math.floor(Date.now()/1000);
const claims = {
  iss:"https://token.actions.githubusercontent.com",
  aud:CRON_AUDIENCE,
  repository:"tuzin7x/pixel-perfect-replica",
  repository_id:"1442365526",
  repository_owner:"tuzin7x",
  workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-sync.yml@refs/heads/main",
  ref:"refs/heads/main",
  event_name:"schedule",
  iat:now,nbf:now-5,exp:now+300,
};
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
function jwt(override:Record<string,unknown> = {}) {
  const base=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const head=base({alg:"RS256",kid:"test-key",typ:"JWT"});
  const body=base({...claims,...override});
  const signed=sign("RSA-SHA256",Buffer.from(head+"."+body),privateKey).toString("base64url");
  return head+"."+body+"."+signed;
}
afterEach(()=>vi.unstubAllGlobals());

describe("GitHub Actions OIDC cron authorization",()=>{
  it("requires exact repository, workflow and branch",()=>{
    expect(matchesGithubCronClaims(claims)).toBe(true);
    expect(matchesGithubCronClaims({...claims,
      workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-ai-agents.yml@refs/heads/main"})).toBe(true);
    expect(matchesGithubCronClaims({...claims,
      workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-roster-backfill.yml@refs/heads/main"})).toBe(true);
    expect(matchesGithubCronClaims({...claims,
      workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-faceit-auto-verify.yml@refs/heads/main"})).toBe(true);
    expect(matchesGithubCronClaims({...claims,
      workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-faceit-auto-verify.yml@refs/heads/other"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,
      workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/cs2-roster-backfill.yml@refs/heads/dev"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,event_name:"push"})).toBe(true);
    expect(matchesGithubCronClaims({...claims,repository:"tuzin7x/other"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,repository_id:"123"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,ref:"refs/heads/dev"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,workflow_ref:"tuzin7x/pixel-perfect-replica/.github/workflows/evil.yml@refs/heads/main"})).toBe(false);
    expect(matchesGithubCronClaims({...claims,exp:now-600})).toBe(false);
    expect(matchesGithubCronClaims({...claims,aud:"other"})).toBe(false);
  });
  it("accepts valid correctly signed GitHub-shaped JWTs",async()=>{
    const jwk=publicKey.export({format:"jwk"});
    vi.stubGlobal("fetch",vi.fn(async()=>Response.json({keys:[{...jwk,kid:"test-key",alg:"RS256",use:"sig"}]})));
    expect(await verifyGithubCronJwt(jwt())).toBe(true);
    expect(await authorizedCronRequest(new Request("https://example.test/api/cron/pandascore",{
      headers:{Authorization:"Bearer "+jwt()},
    }))).toBe(true);
  });
  it("rejects mismatched signature and claims",async()=>{
    expect(await verifyGithubCronJwt(jwt({ref:"refs/heads/other"}))).toBe(false);
    const signed=jwt().split(".");
    const tamperedPayload=Buffer.from(JSON.stringify({...claims,extra:"modified"})).toString("base64url");
    expect(await verifyGithubCronJwt([signed[0],tamperedPayload,signed[2]].join("."))).toBe(false);
    expect(await verifyGithubCronJwt("untrusted")).toBe(false);
    expect(await authorizedCronRequest(new Request("https://example.test/api/cron/pandascore")))
      .toBe(false);
  });
});
