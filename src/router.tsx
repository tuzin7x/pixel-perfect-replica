import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { persistQueryCache } from "./lib/query-persist";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Route transitions should reuse recently fetched data. Queries that need
        // realtime freshness override these defaults and keep their own timers.
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  // Repeat visits render instantly from the last saved cache (client only).
  persistQueryCache(queryClient);

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Start loading a page as soon as the pointer rests on its link.
    defaultPreload: "intent",
    defaultPreloadDelay: 40,
    defaultPreloadStaleTime: 30_000,
    // Re-entering a page reuses its loader data for 30s instead of reloading.
    defaultStaleTime: 30_000,
  });

  return router;
};
