import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it.each([
    "/pro-terminal",
    "/pro-terminal/anomaly",
    "/pro-terminal/market-flow",
    "/pro-terminal/matches",
    "/pro-terminal/matches/match-id",
    "/pro-terminal/wallets",
    "/pro-terminal/wallets/wallet-address",
    "/pro-terminal/settings",
    "/pro-terminal/signals",
    "/pro-terminal/signals/validation",
  ])("includes the administrative parent in %s", (path) => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes(path).map((match) => match.routeId);
    expect(matches).toContain("/_authenticated/pro-terminal");
    if (path === "/pro-terminal/signals/validation")
      expect(matches.at(-1)).toBe("/_authenticated/pro-terminal/signals/validation");
  });
});
