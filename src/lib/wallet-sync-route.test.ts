import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({
  managed: vi.fn(),
  workflow: vi.fn(),
  rpc: vi.fn(),
  database: vi.fn(),
  full: vi.fn(),
  marketCatalog: vi.fn(),
  incremental: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (route: unknown) => route }));
vi.mock("@/integrations/supabase/cron-auth", () => ({ authenticateCronRequest: stubs.managed }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: stubs.rpc } }));
vi.mock("@/lib/cron-oidc.server", () => ({ authorizedWalletWorkflow: stubs.workflow }));
vi.mock("@/lib/wallet-sync.server", () => ({
  runWalletSync: stubs.full,
  loadActiveCs2Markets: stubs.marketCatalog,
}));
vi.mock("@/lib/wallet-incremental-cloud.server", () => ({
  runWalletIncrementalCloud: stubs.incremental,
}));

import { Route as Cron } from "@/routes/api/cron/wallet-sync";
import { Route as Diagnostic } from "@/routes/api/cron/run-wallet-test";
import { Route as Managed } from "@/routes/api/public/jobs/wallet-sync";

type Handler = (args: { request: Request }) => Promise<Response>;
const handlers = (route: unknown) =>
  (route as { server: { handlers: { POST: Handler; GET: Handler } } }).server.handlers;
const condition = `0x${"a".repeat(64)}`;
const request = (method: string, path: string) =>
  new Request(`https://example.test${path}`, { method });
const cronPost = (params: string) =>
  handlers(Cron).POST({ request: request("POST", `/api/cron/wallet-sync?${params}`) });
const managedPost = (waitUntil?: (work: Promise<unknown>) => void) =>
  handlers(Managed).POST({
    request: Object.assign(request("POST", "/api/public/jobs/wallet-sync"), { waitUntil }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WALLET_INCREMENTAL_ENABLED", "true");
  vi.stubEnv("WALLET_INCREMENTAL_CONDITIONS", condition);
  vi.stubEnv("WALLET_INCREMENTAL_AUTO_DISCOVERY", "false");
  stubs.managed.mockResolvedValue(new Response(null, { status: 401 }));
  stubs.workflow.mockResolvedValue(false);
  stubs.rpc.mockReturnValue({ abortSignal: stubs.database });
  stubs.database.mockResolvedValue({ data: { privateReads: true, storage: true }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

it("authorizes a read-only workflow preflight without dispatching either collector", async () => {
  stubs.workflow.mockImplementation(async (_request, intent) => intent === "preflight");
  const response = await handlers(Cron).GET({ request: request("GET", "/api/cron/wallet-sync") });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ status: "ready" });
  expect(stubs.rpc).toHaveBeenCalledExactlyOnceWith("wallet_incremental_preflight");
  expect((await cronPost("mode=incremental")).status).toBe(401);
  expect(stubs.incremental).not.toHaveBeenCalled();
  expect(stubs.full).not.toHaveBeenCalled();
});

it("returns the manual GitHub result and never switches to the legacy collector", async () => {
  stubs.workflow.mockResolvedValue(true);
  stubs.incremental
    .mockResolvedValueOnce({ status: "success", runId: "manual" })
    .mockResolvedValueOnce({ status: "error" });
  expect((await cronPost("mode=incremental")).status).toBe(200);
  expect((await cronPost("mode=incremental")).status).toBe(502);
  expect((await cronPost("mode=full")).status).toBe(400);
  vi.stubEnv("WALLET_INCREMENTAL_ENABLED", "false");
  expect((await cronPost("mode=live")).status).toBe(503);
  expect(stubs.full).not.toHaveBeenCalled();
});

it("hands off the managed request without a browser session and requires a runtime context", async () => {
  expect((await managedPost()).status).toBe(401);
  expect(stubs.workflow).not.toHaveBeenCalled();
  expect(stubs.rpc).not.toHaveBeenCalled();
  stubs.managed.mockResolvedValue(null);
  expect(await (await managedPost()).json()).toMatchObject({ reason: "worker_context_missing" });
  const worker = vi.fn<(work: Promise<unknown>) => void>();
  stubs.incremental.mockResolvedValue({ status: "success" });
  expect((await managedPost(worker)).status).toBe(202);
  expect(worker).toHaveBeenCalledOnce();
  await worker.mock.calls[0]?.[0];
  expect(stubs.incremental).toHaveBeenCalledExactlyOnceWith(expect.anything(), [condition]);
});

it("fails closed on missing 0183 or unsafe 0181 across manual, managed and diagnostic paths", async () => {
  stubs.managed.mockResolvedValue(null);
  const worker = vi.fn<(work: Promise<unknown>) => void>();
  stubs.database.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  expect(await (await managedPost(worker)).json()).toMatchObject({
    reason: "wallet_migration_0183_missing",
  });
  stubs.database.mockResolvedValue({ data: { privateReads: false, storage: true } });
  expect((await managedPost(worker)).status).toBe(503);
  expect(await (await cronPost("mode=incremental&wait=1")).json()).toMatchObject({
    reason: "wallet_private_reads_unverified",
  });
  vi.stubEnv("WALLET_INCREMENTAL_ENABLED", "false");
  const diagnostic = await handlers(Diagnostic).POST({
    request: request("POST", "/api/cron/run-wallet-test"),
  });
  expect(diagnostic.status).toBe(503);
  expect(stubs.full).not.toHaveBeenCalled();
  expect(stubs.incremental).not.toHaveBeenCalled();
  expect(worker).not.toHaveBeenCalled();
});

it("automatically selects at most ten verified CS2 conditions when explicitly opted in (7x NEXT)", async () => {
  vi.stubEnv("WALLET_INCREMENTAL_CONDITIONS", "");
  vi.stubEnv("WALLET_INCREMENTAL_AUTO_DISCOVERY", "true");
  stubs.managed.mockResolvedValue(null);
  const ids = ["a", "b", "c", "d", "e", "f"].map((letter) => `0x${letter.repeat(64)}`);
  stubs.marketCatalog.mockResolvedValue({
    games: [
      ...ids.map((marketId) => ({ marketId })),
      { marketId: ids[0]!.toUpperCase() },
      { marketId: "not-a-condition" },
    ],
    errors: [],
  });
  stubs.incremental.mockResolvedValue({ status: "success" });

  const preflight = await handlers(Cron).GET({
    request: request("GET", "/api/cron/wallet-sync"),
  });
  expect(await preflight.json()).toMatchObject({
    status: "ready",
    conditionsConfigured: true,
  });
  expect(stubs.marketCatalog).not.toHaveBeenCalled();

  const worker = vi.fn<(work: Promise<unknown>) => void>();
  expect((await managedPost(worker)).status).toBe(202);
  await worker.mock.calls[0]?.[0];
  expect(stubs.incremental).toHaveBeenCalledOnce();
  const selected = stubs.incremental.mock.calls[0]?.[1] as string[];
  expect(selected.length).toBeLessThanOrEqual(10);
  expect(selected.length).toBeGreaterThan(0);
  expect(selected.slice(0, 2)).toEqual(ids.slice(0, 2));
  expect(new Set(selected).size).toBe(selected.length);
  expect(selected.every((id) => ids.includes(id))).toBe(true);
  expect(stubs.marketCatalog).toHaveBeenCalledOnce();
});

it("never falls back to discovery when the operator provided an invalid static allowlist", async () => {
  vi.stubEnv("WALLET_INCREMENTAL_CONDITIONS", "invalid");
  vi.stubEnv("WALLET_INCREMENTAL_AUTO_DISCOVERY", "true");
  stubs.managed.mockResolvedValue(null);
  const worker = vi.fn<(work: Promise<unknown>) => void>();
  const response = await managedPost(worker);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ reason: "incremental_conditions_missing" });
  expect(stubs.marketCatalog).not.toHaveBeenCalled();
  expect(stubs.incremental).not.toHaveBeenCalled();
});

it("blocks incremental writes when auto-discovery cannot verify markets", async () => {
  vi.stubEnv("WALLET_INCREMENTAL_CONDITIONS", "");
  vi.stubEnv("WALLET_INCREMENTAL_AUTO_DISCOVERY", "true");
  stubs.managed.mockResolvedValue(null);
  stubs.marketCatalog.mockResolvedValue({ games: [], errors: ["Gamma unavailable"] });
  const worker = vi.fn<(work: Promise<unknown>) => void>();
  const response = await managedPost(worker);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ reason: "incremental_market_discovery_failed" });
  expect(stubs.incremental).not.toHaveBeenCalled();
  expect(worker).not.toHaveBeenCalled();
});
