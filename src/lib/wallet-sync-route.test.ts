import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({
  managed: vi.fn(),
  workflow: vi.fn(),
  waitUntil: vi.fn(),
  full: vi.fn(),
  incremental: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (route: unknown) => route }));
vi.mock("@/integrations/supabase/cron-auth", () => ({ authenticateCronRequest: stubs.managed }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/cron-oidc.server", () => ({ authorizedWalletWorkflow: stubs.workflow }));
vi.mock("@/lib/worker-context", () => ({ currentWaitUntil: () => stubs.waitUntil }));
vi.mock("@/lib/wallet-sync.server", () => ({ runWalletSync: stubs.full }));
vi.mock("@/lib/wallet-incremental-cloud.server", () => ({
  runWalletIncrementalCloud: stubs.incremental,
}));

import { Route } from "@/routes/api/cron/wallet-sync";

const { POST } = (
  Route as unknown as {
    server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } };
  }
).server.handlers;
const call = (mode = "") =>
  POST({
    request: new Request(`https://example.test/api/cron/wallet-sync?${mode}`, {
      method: "POST",
    }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WALLET_INCREMENTAL_ENABLED", "false");
  stubs.managed.mockResolvedValue(new Response(null, { status: 401 }));
  stubs.workflow.mockResolvedValue(false);
});
afterEach(() => vi.unstubAllEnvs());

it("reports the completed GitHub run and rejects failures at HTTP level", async () => {
  stubs.workflow.mockResolvedValue(true);
  stubs.full
    .mockResolvedValueOnce({ status: "success" })
    .mockResolvedValueOnce({ status: "error" });
  expect((await call("mode=full")).status).toBe(200);
  expect((await call("mode=full")).status).toBe(502);
  expect(stubs.waitUntil).not.toHaveBeenCalled();
});

it("keeps the incremental pilot dormant until explicitly enabled", async () => {
  expect((await call("mode=incremental")).status).toBe(401);
  stubs.managed.mockResolvedValue(null);
  expect((await call("mode=incremental")).status).toBe(503);
  expect(stubs.incremental).not.toHaveBeenCalled();
  vi.stubEnv("WALLET_INCREMENTAL_ENABLED", "true");
  stubs.incremental.mockResolvedValue({ status: "partial" });
  expect((await call("mode=incremental&wait=1")).status).toBe(200);
  expect(stubs.incremental).toHaveBeenCalledOnce();
  expect(stubs.full).not.toHaveBeenCalled();
});
