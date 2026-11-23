import type { PropsWithChildren } from "react";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route as AnomalyRoute } from "@/routes/_authenticated/pro-terminal/anomaly/index";
import { Route as SettingsRoute } from "@/routes/_authenticated/pro-terminal/settings/index";
import { Route as WalletsRoute } from "@/routes/_authenticated/pro-terminal/wallets/index";
import { Route as TerminalRoute } from "@/routes/_authenticated/pro-terminal/route";
import { terminalKeys } from "@/lib/pro-terminal-view";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: PropsWithChildren) => children,
}));
vi.mock("@/features/terminal/components/anomaly-radar-view", () => ({ AnomalyRadarView: () => null }));
// Fluxo do dinheiro (redesign 23/11) navigates by the Fixers workspace tabs, not a "back" link.
vi.mock("@/features/terminal/components/settings-view", () => ({ SettingsView: () => null }));
vi.mock("@/features/terminal/components/wallet-list-view", () => ({ WalletListView: () => null }));
const readProfile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queries", () => ({ currentUserQuery: { queryKey: ["me"], queryFn: readProfile } }));

afterEach(() => cleanup());

describe("Navegação do Terminal", () => {
  // Redesign 2026-11-23: the Fixers workspace tabs (in AppShell) navigate between pages; the old
  // "Voltar ao dashboard" link was redundant and was removed.
  it.each([
    ["/pro-terminal/anomaly", AnomalyRoute],
    ["/pro-terminal/settings", SettingsRoute],
    ["/pro-terminal/wallets", WalletsRoute],
  ] as const)("renders %s without a redundant back link", async (path, sourceRoute) => {
    const root = createRootRoute();
    const tree = root.addChildren([
      createRoute({ getParentRoute: () => root, path, component: sourceRoute.options.component! }),
    ]);
    const history = createMemoryHistory({ initialEntries: [path] });
    const router = createRouter({ routeTree: tree, history });
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(history.location.pathname).toBe(path));
    expect(screen.queryByRole("link", { name: /Voltar ao/ })).toBeNull();
  });
});

describe("Acesso ao Terminal", () => {
  const beforeLoad = TerminalRoute.options.beforeLoad!;
  const check = (queryClient: QueryClient) =>
    beforeLoad({ context: { queryClient, user: { id: "viewer" } } } as Parameters<
      typeof beforeLoad
    >[0]);
  const gate = (member: { id: string; isAdmin: boolean } | null) => {
    readProfile.mockResolvedValueOnce(member);
    return check(new QueryClient());
  };

  it.each([null, { id: "viewer", isAdmin: false }, { id: "old-session", isAdmin: true }])(
    "redirects a missing, non-admin, or stale-identity profile",
    async (member) => {
      await expect(gate(member)).rejects.toMatchObject({ options: { to: "/painel" } });
    },
  );

  it("admits an admin profile that matches the authenticated session", async () => {
    await expect(gate({ id: "viewer", isAdmin: true })).resolves.toBeUndefined();
  });

  it("rechecks the current role and clears Terminal data when the same account loses admin", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["me"], { id: "viewer", isAdmin: true });
    queryClient.setQueryData(terminalKeys.wallets, [{ id: "private-wallet" }]);
    readProfile.mockResolvedValueOnce({ id: "viewer", isAdmin: false });

    await expect(check(queryClient)).rejects.toMatchObject({ options: { to: "/painel" } });
    expect(queryClient.getQueryData(terminalKeys.wallets)).toBeUndefined();
  });
});
