import { createFileRoute } from "@tanstack/react-router";
import { Dashboard, DashboardLoadError, DashboardPending } from "@/components/painel-dashboard";
import { FirstPaintGate } from "@/lib/first-paint/holder";
import { loaderRead } from "@/lib/first-paint/loader-read";
import { currentUserQuery, dataSourcesQuery, matchesQuery, openOpinionsQuery } from "@/lib/queries";
import { settleWithin } from "@/lib/settle-within";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel — 7x Intelligence" },
      { name: "description", content: "Partidas, previsões e qualidade dos dados de CS2." },
      { property: "og:title", content: "Painel — 7x Intelligence" },
      { property: "og:description", content: "Partidas, previsões e qualidade dos dados de CS2." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      loaderRead(context.queryClient, matchesQuery),
      loaderRead(context.queryClient, dataSourcesQuery),
      // Wanted by the first render (profile time zone, picks already in the ledger) but not
      // required: they run next to the reads above and never fail or hold the page.
      settleWithin(context.queryClient.prefetchQuery(currentUserQuery), 1500),
      settleWithin(context.queryClient.prefetchQuery(openOpinionsQuery), 1500),
    ]),
  component: DashboardRoute,
  pendingComponent: DashboardPending,
  errorComponent: DashboardLoadError,
});

/** The page itself is `Dashboard` (components/painel-dashboard.tsx), also rendered by the
 * server as the first paint; the gate keeps that markup on screen until this mounts. */
function DashboardRoute() {
  return (
    <FirstPaintGate>
      <Dashboard />
    </FirstPaintGate>
  );
}
