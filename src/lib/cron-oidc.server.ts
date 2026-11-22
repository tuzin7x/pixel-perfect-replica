import { createPublicKey, timingSafeEqual, verify } from "node:crypto";

/**
 * Passwordless GitHub Actions authentication for the PandaScore cron.
 *
 * Only OIDC tokens signed by GitHub, issued for this exact repository,
 * workflow path on main, and our private audience are authorized.
 * No GitHub or Lovable shared secret is needed.
 */
const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
export const CRON_AUDIENCE = "cs2-intelligence-cron-v1";
export const WALLET_CRON_AUDIENCE = "7x-wallet-sync-v1";
const REPO_ID = "1442365526";
const WORKFLOW_REFS = [
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-sync.yml@refs/heads/main",
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-ai-agents.yml@refs/heads/main",
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-roster-backfill.yml@refs/heads/main",
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-faceit-auto-verify.yml@refs/heads/main",
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-ml.yml@refs/heads/main",
] as const;
const WALLET_WORKFLOW =
  "tuzin7x/pixel-perfect-replica/.github/workflows/cs2-wallet-sync.yml";
const WALLET_DEVELOPMENT_REF = "refs/heads/feature/7x-wallet-tracker-v2";
const GITHUB_JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
type Jwk = JsonWebKey & { kid?:string; kty?:string; use?:string; alg?:string };
type Claims = Record<string,unknown>;
let jwksCache: {keys:Jwk[]; loadedAt:number}|null = null;

function parseJwtPart<T>(value:string):T|null {
  if(!/^[a-zA-Z0-9_-]+$/.test(value)) return null;
  try {
    const decoded=Buffer.from(value,"base64url");
    if(decoded.length>8000) return null;
    const parsed:unknown=JSON.parse(decoded.toString("utf8"));
    return parsed && typeof parsed==="object" && !Array.isArray(parsed) ? parsed as T : null;
  } catch { return null; }
}

function matchesCommonClaims(claims: Claims, now: number, audience: string): boolean {
  return (
    claims.iss === GITHUB_ISSUER &&
    claims.aud === audience &&
    claims.repository === "tuzin7x/pixel-perfect-replica" &&
    String(claims.repository_id) === REPO_ID &&
    claims.repository_owner === "tuzin7x" &&
    typeof claims.exp === "number" &&
    claims.exp >= now - 30 &&
    typeof claims.nbf === "number" &&
    claims.nbf <= now + 30 &&
    typeof claims.iat === "number" &&
    claims.iat <= now + 30 &&
    claims.iat >= now - 600
  );
}
export function matchesGithubCronClaims(
  claims: Claims,
  now = Math.floor(Date.now() / 1000),
): boolean {
  return (
    matchesCommonClaims(claims, now, CRON_AUDIENCE) &&
    claims.ref === "refs/heads/main" &&
    WORKFLOW_REFS.some((ref) => claims.workflow_ref === ref) &&
    (claims.event_name === "schedule" ||
      claims.event_name === "workflow_dispatch" ||
      claims.event_name === "push")
  );
}

export function matchesGithubWalletCronClaims(
  claims: Claims,
  now = Math.floor(Date.now() / 1000),
  intent: "write" | "preflight" = "write",
) {
  return (
    matchesCommonClaims(claims, now, WALLET_CRON_AUDIENCE) &&
    (claims.ref === "refs/heads/main" ||
      (intent === "preflight" && claims.ref === WALLET_DEVELOPMENT_REF)) &&
    claims.workflow_ref === `${WALLET_WORKFLOW}@${claims.ref}` &&
    (claims.event_name === "workflow_dispatch" ||
      // Scheduled collection can only run from main, never from a dev branch.
      (claims.event_name === "schedule" && claims.ref === "refs/heads/main" && intent === "write"))
  );
}

async function githubJwks():Promise<Jwk[]> {
  if(jwksCache&&Date.now()-jwksCache.loadedAt<60*60_000) return jwksCache.keys;
  const response=await fetch(GITHUB_JWKS_URL,{
    headers:{Accept:"application/json"},signal:AbortSignal.timeout(12_000),
  });
  if(!response.ok) throw new Error("GitHub JWKS unavailable");
  const body:unknown=await response.json();
  if(!body || typeof body!=="object" || !("keys" in body) ||
    !Array.isArray(body.keys)) throw new Error("Invalid GitHub JWKS");
  const keys=body.keys as Jwk[];
  if(!keys.length||keys.length>30)throw new Error("Invalid JWKS length");
  jwksCache={keys,loadedAt:Date.now()};
  return keys;
}

export async function verifyGithubCronJwt(
  token: string,
  matches = matchesGithubCronClaims,
): Promise<boolean> {
  if(token.length<100||token.length>12000)return false;
  const parts=token.split(".");
  if(parts.length!==3) return false;
  const [head,data,sig]=parts;
  if(!head||!data||!sig || !/^[a-zA-Z0-9_-]+$/.test(sig))return false;
  const header=parseJwtPart<{alg?:unknown;kid?:unknown;typ?:unknown}>(head);
  const claims=parseJwtPart<Claims>(data);
  if (
    !header ||
    !claims ||
    header.alg !== "RS256" ||
    typeof header.kid !== "string" ||
    !matches(claims)
  )
    return false;
  try {
    const keys=await githubJwks();
    const jwk=keys.find(key=>key.kid===header.kid && key.kty==="RSA" &&
      (!key.use||key.use==="sig") && (!key.alg||key.alg==="RS256"));
    if(!jwk)return false;
    const key=createPublicKey({key:jwk,format:"jwk"} as Parameters<typeof createPublicKey>[0]);
    return verify("RSA-SHA256",Buffer.from(head+"."+data),key,Buffer.from(sig,"base64url"));
  } catch { return false; }
}

export async function authorizedWalletWorkflow(
  request: Request,
  intent: "write" | "preflight" = "write",
): Promise<boolean> {
  const auth = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "");
  return (
    !!auth?.[1] &&
    verifyGithubCronJwt(auth[1], (claims) =>
      matchesGithubWalletCronClaims(claims, undefined, intent),
    )
  );
}

/** Legacy secret is still supported for a future migration, if set by the owner. */
function verifyLegacySecret(token:string):boolean {
  const secret=process.env["CS2_CRON_SECRET"];
  if(!secret || Buffer.byteLength(secret)<32)return false;
  const a=Buffer.from(token),b=Buffer.from(secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}

export async function authorizedCronRequest(request:Request):Promise<boolean> {
  const authorization=request.headers.get("authorization")??"";
  if(!authorization.startsWith("Bearer "))return false;
  const token=authorization.slice(7);
  if(verifyLegacySecret(token))return true;
  return verifyGithubCronJwt(token);
}
