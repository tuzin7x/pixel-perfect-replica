import { createFileRoute } from "@tanstack/react-router";
import { MatchPageView } from "@/components/match-page";
import { FirstPaintGate } from "@/lib/first-paint/holder";
import { loaderRead } from "@/lib/first-paint/loader-read";
import { currentUserQuery, matchOpinionQuery, matchQuery } from "@/lib/queries";
import { settleWithin } from "@/lib/settle-within";

export const Route = createFileRoute("/_authenticated/partidas/$matchId")({
  head: () => ({
    meta: [
      { title: "Central da partida — 7x Intelligence" },
      { name: "description", content: "Partida de CS2 com transmissão, placar, mapas, forma e confrontos." },
      { property: "og:title", content: "Central da partida — 7x Intelligence" },
      { property: "og:description", content: "Informações competitivas de CS2 com fontes verificáveis." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  loader: async ({ context, params }) => {
    // Wanted by the first render (profile time zone, the pick already in the ledger) but not
    // required: they run next to the fixture read and never fail or hold the page.
    const extras = Promise.all([
      settleWithin(context.queryClient.prefetchQuery(currentUserQuery), 1500),
      settleWithin(context.queryClient.prefetchQuery(matchOpinionQuery(params.matchId)), 1500),
    ]);
    const match = await loaderRead(context.queryClient, matchQuery(params.matchId));
    await extras;
    return match;
  },
  component: MatchPage,
});

/** The page itself is `MatchPageView` (components/match-page.tsx), also rendered by the server
 * as the first paint; the gate keeps that markup on screen until this mounts. */
function MatchPage() {
  const { matchId } = Route.useParams();
  return (
    <FirstPaintGate>
      <MatchPageView matchId={matchId} />
    </FirstPaintGate>
  );
}
