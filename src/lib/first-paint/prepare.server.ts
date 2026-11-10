/**
 * Server only: starts the first-paint snapshot of the current request (visitor's own token,
 * RLS; ./snapshot.server.ts) and registers what the pending slot of the signed-in layout will
 * render once it is ready. The document is NOT held for it: the shell (styles, scripts) goes out
 * at once and the first screen is streamed into it when the reads end, so a slow database
 * costs the visitor nothing. Nothing is returned to the router, so no data is serialised: the
 * browser receives only the rendered HTML.
 */
import type { QueryClient } from "@tanstack/react-query";
import { firstPaintRequest, loadFirstPaintSnapshot } from "./snapshot.server";
import { setFirstPaint, type FirstPaintView } from "./store";

export async function prepareServerFirstPaint(queryClient: QueryClient): Promise<void> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const request = getRequest();
  // No cookie (or not a document GET of the two pages): nothing is registered, nothing is read.
  const wanted = request ? firstPaintRequest(request) : null;
  if (!request || !wanted) return;
  const ready = loadFirstPaintSnapshot(request).then(async (snapshot): Promise<FirstPaintView | null> => {
    if (!snapshot) return null;
    const { FirstPaintView } = await import("./server-view");
    for (const seed of snapshot.seeds) queryClient.setQueryData(seed.key as unknown[], seed.data);
    return FirstPaintView;
  }).catch(() => null);
  setFirstPaint(queryClient, { target: wanted.target, ready });
}
