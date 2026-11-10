/**
 * Guard rails of the first paint (performance v2, 2026-11-10), read from the source so a later
 * edit cannot quietly change them: the login stays in the browser (the signed-in area is not
 * server-rendered and its session check is the local one), server functions keep requiring the
 * Authorization header and ignore cookies, and the root hook that prepares the first paint
 * returns nothing to the router (no member data is serialised into the page).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

describe("the login path is unchanged", () => {
  it("the signed-in area is still client-rendered and gated by the local session", () => {
    const route = code("src/routes/_authenticated/route.tsx");
    expect(route).toMatch(/ssr:\s*false/);
    expect(route).toMatch(/ensureQueryData\(verifiedAuthUserQuery\)/);
    expect(route).toMatch(/throw redirect\(\{ to: "\/auth"/);
    // The stand-in never takes over a client navigation (as when the route had none).
    expect(route).toMatch(/pendingMs:\s*Number\.POSITIVE_INFINITY/);
    // The session check itself reads the browser session, not a cookie.
    const queries = code("src/lib/queries.ts");
    expect(queries).toMatch(/supabase\.auth\.getSession\(\)/);
    expect(queries).not.toMatch(/cookie/i);
  });

  it("server functions still require the Authorization header and never read a cookie", () => {
    const middleware = code("src/integrations/supabase/auth-middleware.ts");
    expect(middleware).toMatch(/request\.headers\.get\('authorization'\)/);
    expect(middleware).toMatch(/Unauthorized: No authorization header provided/);
    expect(middleware).not.toMatch(/cookie/i);
    const start = code("src/start.ts");
    expect(start).toMatch(/Authorization: `Bearer \$\{token\}`/);
    expect(start).toMatch(/createCsrfMiddleware/);
    expect(start).not.toMatch(/cookie/i);
  });

  it("the root hook returns nothing and the server answer is marked private", () => {
    expect(code("src/routes/__root.tsx")).toMatch(/beforeLoad: \(\{ context, location \}\) => prepareFirstPaint\(context\.queryClient, location\.pathname\)/);
    const prepare = code("src/lib/first-paint/prepare.ts");
    expect(prepare).toMatch(/Promise<void>/);
    expect(prepare).not.toMatch(/return [^;\n]/);
    expect(code("src/lib/first-paint/prepare.server.ts"))
      .toMatch(/export async function prepareServerFirstPaint\(queryClient: QueryClient\): Promise<void>/);
    expect(code("src/server.ts")).toMatch(/withMemberCacheHeaders\(request,/);
  });

  it("the logout button removes the mirror before anything else", () => {
    const shell = code("src/components/app-shell.tsx");
    const signOut = shell.slice(shell.indexOf("const signOut = async"), shell.indexOf("const side ="));
    expect(signOut.indexOf("clearSessionMirror()")).toBeGreaterThan(-1);
    expect(signOut.indexOf("clearSessionMirror()")).toBeLessThan(signOut.indexOf("supabase.auth.signOut()"));
  });
});
