import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  authorizedCronRequest,
  authorizedWalletWorkflow,
  matchesGithubCronClaims,
  verifyGithubCronJwt,
  CRON_AUDIENCE,
  WALLET_CRON_AUDIENCE,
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
// Every test gets the test JWKS. Without it, "rejects ..." fetched the REAL GitHub JWKS
// (network in a unit test), the module cached those keys for an hour and, whenever that
// test ran first (vitest --sequence.shuffle, seeds 3 and 2026), "accepts ..." failed: its
// "test-key" was not in the cached set. Offline, the tampered token was refused only because
// the fetch failed, so the signature check was never exercised (bug hunt 2026-11-09).
const jwksFetch=vi.fn(async(..._args:unknown[])=>Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test-key",alg:"RS256",use:"sig"}]}));
beforeEach(()=>{jwksFetch.mockClear();vi.stubGlobal("fetch",jwksFetch);});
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
    expect(await verifyGithubCronJwt(jwt())).toBe(true);
    expect(await authorizedCronRequest(new Request("https://example.test/api/cron/pandascore",{
      headers:{Authorization:"Bearer "+jwt()},
    }))).toBe(true);
  });
  it("scopes signed wallet tokens to the manual workflow and limits development to preflight", async () => {
    const wallet = {
      aud: WALLET_CRON_AUDIENCE,
      workflow_ref:
        "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-wallet-sync.yml@refs/heads/main",
      event_name: "workflow_dispatch",
    };
    const call = (token: string, intent: "write" | "preflight" = "write") =>
      authorizedWalletWorkflow(
        new Request("https://example.test/api/cron/wallet-sync", {
          headers: { Authorization: "Bearer " + token },
        }),
        intent,
      );
    expect(await call(jwt(wallet))).toBe(true);
    expect(await call(jwt(wallet), "preflight")).toBe(true);
    expect(await call(jwt())).toBe(false);
    expect(await call(jwt({ ...wallet, ref: "refs/heads/feature/7x-wallet-tracker-v2" }))).toBe(
      false,
    );
    const development = {
      ...wallet,
      ref: "refs/heads/feature/7x-wallet-tracker-v2",
      workflow_ref: wallet.workflow_ref.replace(
        "refs/heads/main",
        "refs/heads/feature/7x-wallet-tracker-v2",
      ),
    };
    expect(await call(jwt(development), "preflight")).toBe(true);
    expect(await call(jwt(development))).toBe(false);
    expect(await call(jwt({ ...development, repository_id: "123" }), "preflight")).toBe(false);
    expect(await call(jwt({ ...wallet, aud: CRON_AUDIENCE }))).toBe(false);
    expect(await call(jwt({ ...wallet, event_name: "push" }))).toBe(false);
    // Scheduled writes are accepted only for the signed wallet workflow on main.
    expect(await call(jwt({ ...wallet, event_name: "schedule" }))).toBe(true);
    expect(await call(jwt({ ...wallet, event_name: "schedule" }), "preflight")).toBe(false);
    expect(await call(jwt({ ...development, event_name: "schedule" }))).toBe(false);
    expect(await call(jwt({ ...wallet, event_name: "repository_dispatch" }))).toBe(false);
    expect(await verifyGithubCronJwt(jwt(wallet))).toBe(false);
  });
  it("rejects mismatched signature and claims",async()=>{
    expect(await verifyGithubCronJwt(jwt({ref:"refs/heads/other"}))).toBe(false);
    // The key is available (a good token passes), so the refusal below is the signature check.
    expect(await verifyGithubCronJwt(jwt())).toBe(true);
    const signed=jwt().split(".");
    const tamperedPayload=Buffer.from(JSON.stringify({...claims,extra:"modified"})).toString("base64url");
    expect(await verifyGithubCronJwt([signed[0],tamperedPayload,signed[2]].join("."))).toBe(false);
    expect(await verifyGithubCronJwt("untrusted")).toBe(false);
    expect(await authorizedCronRequest(new Request("https://example.test/api/cron/pandascore")))
      .toBe(false);
  });
  it("never reaches the real GitHub JWKS: only the stubbed fetch is used, in any test order",async()=>{
    vi.resetModules();
    const fresh=await import("./cron-oidc.server");
    const signed=jwt().split(".");
    const tampered=[signed[0],Buffer.from(JSON.stringify({...claims,extra:"modified"})).toString("base64url"),signed[2]].join(".");
    expect(await fresh.verifyGithubCronJwt(tampered)).toBe(false);
    expect(jwksFetch).toHaveBeenCalledTimes(1);
    expect(String(jwksFetch.mock.calls[0]?.[0])).toBe("https://token.actions.githubusercontent.com/.well-known/jwks");
    // Same module instance: the cached test key verifies a good token without another fetch.
    expect(await fresh.verifyGithubCronJwt(jwt())).toBe(true);
    expect(jwksFetch).toHaveBeenCalledTimes(1);
  });
});
