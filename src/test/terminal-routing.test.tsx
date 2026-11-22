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
import { Route as MarketFlowRoute } from "@/routes/_authenticated/pro-terminal/market-flow/index";
import { Route as SettingsRoute } from "@/routes/_authenticated/pro-terminal/settings/index";
import { Route as WalletsRoute } from "@/routes/_authenticated/pro-terminal/wallets/index";
import { Route as TerminalRoute } from "@/routes/_authenticated/pro-terminal/route";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: PropsWithChildren) => children,
}));
vi.mock("@/components/pro-terminal/anomaly-radar-view", () => ({ AnomalyRadarView: () => null }));
vi.mock("@/components/pro-terminal/market-flow-view", () => ({ MarketFlowView: () => null }));
vi.mock("@/components/pro-terminal/settings-view", () => ({ SettingsView: () => null }));
vi.mock("@/components/pro-terminal/wallet-list-view", () => ({ WalletListView: () => null }));
vi.mock("@/lib/queries", () => ({
  currentUserQuery: { queryKey: ["me"], queryFn: async () => null },
}));

afterEach(() => cleanup());

describe("Navegação do Terminal", () => {
  it.each([
    ["/pro-terminal/anomaly", AnomalyRoute],
    ["/pro-terminal/market-flow", MarketFlowRoute],
    ["/pro-terminal/settings", SettingsRoute],
    ["/pro-terminal/wallets", WalletsRoute],
  ] as const)("volta de %s à visão geral", async (path, sourceRoute) => {
    const root = createRootRoute();
    const tree = root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/pro-terminal",
        component: () => <h1>Visão geral do Terminal</h1>,
      }),
      createRoute({
        getParentRoute: () => root,
        path,
        component: sourceRoute.options.component!,
      }),
    ]);
    const history = createMemoryHistory({ initialEntries: [path] });
    const router = createRouter({ routeTree: tree, history });
    render(<RouterProvider router={router} />);
    fireEvent.click(await screen.findByRole("link", { name: /Voltar ao/ }));
    await waitFor(() => expect(history.location.pathname).toBe("/pro-terminal"));
    expect(
      await screen.findByRole("heading", { name: "Visão geral do Terminal" }),
    ).toBeInTheDocument();
  });
});

describe("Acesso ao Terminal", () => {
  const beforeLoad = TerminalRoute.options.beforeLoad!;
  const gate = (member: { id: string; isAdmin: boolean } | null) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["me"], member);
    return beforeLoad({ context: { queryClient, user: { id: "viewer" } } } as Parameters<
      typeof beforeLoad
    >[0]);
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
});
