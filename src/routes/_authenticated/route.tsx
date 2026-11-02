import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MatchAlerts } from "@/components/match-alerts";
import { DbStreamContext, useCs2DatabaseRealtime } from "@/lib/use-cs2-database-realtime";
import { currentUserQuery, verifiedAuthUserQuery } from "@/lib/queries";

function AuthenticatedLayout() {
  // The parent route stays mounted while navigating between child pages.
  // Keep the Realtime channel and match-alert polling alive across navigation.
  const { data: me } = useQuery(currentUserQuery);
  const dbLive = useCs2DatabaseRealtime(me?.id);
  return (
    <DbStreamContext.Provider value={dbLive}>
      <MatchAlerts />
      <Outlet />
    </DbStreamContext.Provider>
  );
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location, context }) => {
    const user = await context.queryClient.ensureQueryData(verifiedAuthUserQuery);
    if (!user) {
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    return { user };
  },
  component: AuthenticatedLayout,
});
