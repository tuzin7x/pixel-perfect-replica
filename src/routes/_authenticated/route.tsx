import { Suspense, use } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MatchAlerts } from "@/components/match-alerts";
import { DbStreamContext, useCs2DatabaseRealtime } from "@/lib/use-cs2-database-realtime";
import { currentUserQuery } from "@/lib/queries";
import { FirstPaintHolder } from "@/lib/first-paint/holder";
import { getFirstPaint, PHONE_BACKDROP_MEDIA, type FirstPaintRender } from "@/lib/first-paint/store";
import heroPhone from "@/assets/hero-operator-phone.jpg";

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

/**
 * What stands in for the signed-in area while it loads in the browser (this route is not
 * server-rendered: the session lives in localStorage). Performance v2 (2026-11-10):
 *  - on the server, when the request carried the access-token mirror (`lib/first-paint`), a
 *    slot is sent with the page shell and, once the visitor's own RLS reads end, the first
 *    screen of the Painel / match page is streamed into it, rendered by the real page
 *    component; when the reads fail the slot stays empty; without the cookie nothing, as before;
 *  - in the browser, that markup is kept on screen as inert HTML until the page mounts.
 * A render error stays inside the boundary: the visitor then gets the old empty slot.
 */
function AuthenticatedPending() {
  const firstPaint = getFirstPaint(useQueryClient());
  if (!firstPaint) return <FirstPaintHolder />;
  return (
    <>
      {/* The backdrop picture of the signed-in pages (portrait phones) is otherwise found only
          after the stylesheet is parsed and the page laid out; announced with the shell, at the
          default low priority of an image, it is there when the first screen is painted. React
          moves this tag to <head>. */}
      <link rel="preload" as="image" href={heroPhone} media={PHONE_BACKDROP_MEDIA} />
      <div data-7x-first-paint="">
        <Suspense fallback={null}>
          <ServerFirstPaint entry={firstPaint} />
        </Suspense>
      </div>
    </>
  );
}

/** Server only: waits (inside its own boundary, so the shell is not held) for the reads. */
function ServerFirstPaint({ entry }: { entry: FirstPaintRender }) {
  const View = use(entry.ready);
  return View ? <View target={entry.target} /> : null;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // The stand-in below must NOT be a lazy chunk (this project splits `pendingComponent` by
  // default, vite.config.ts): on the server it is the Suspense FALLBACK of this route, and a
  // fallback that itself suspends while its chunk loads (the first request of every server
  // start / worker isolate) made React's streaming renderer throw "A previously unvisited
  // boundary must have exactly one root segment" and cut the document in the middle, for every
  // signed-in page. Only the layout component is split here.
  codeSplitGroupings: [["component"]],
  beforeLoad: async ({ location, context }) => {
    // Lazy: beforeLoad stays in the main bundle, and a static import pulled the
    // query layer and Supabase into every public page's first load.
    const { verifiedAuthUserQuery } = await import("@/lib/queries");
    const user = await context.queryClient.ensureQueryData(verifiedAuthUserQuery);
    if (!user) {
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    // Closed site: an account the owner has not approved yet only sees the waiting page.
    const { accountApprovalQuery } = await import("@/lib/queries");
    const status = await context.queryClient.ensureQueryData(accountApprovalQuery(user.id));
    if (status !== "approved") throw redirect({ to: "/aguardando" });
    return { user };
  },
  component: AuthenticatedLayout,
  // Only the stand-in of the first document load (above). `Infinity` keeps client navigations
  // exactly as before, when this route had no pending component: the previous page stays until
  // the session check ends, never a blank slot.
  pendingComponent: AuthenticatedPending,
  pendingMs: Number.POSITIVE_INFINITY,
  // No minimum time on screen. A route WITH a pending component that is hydrated as pending
  // (every first load of a signed-in page) is held by the router for `pendingMinMs` counted
  // from the moment its own load ends (router default: 500 ms; `offerPending` in
  // @tanstack/router-core). That minimum exists to avoid a spinner that flashes; this stand-in
  // is an empty slot or the server's first screen, so it only kept the real page back: every
  // signed-in page appeared ~0,5 s later than before the stand-in existed (review 2026-11-10).
  pendingMinMs: 0,
});
