/**
 * Loader read of the two server-rendered pages (see ./cookie.ts).
 *
 * Normally `ensureQueryData`, exactly as before: a repeat visit renders at once from the saved
 * query cache and refreshes in the background. While the SERVER's first paint is on screen,
 * though, that markup is newer than the saved cache, so replacing it with the saved copy would
 * show older data for a moment; the page then waits for a fresh read (the query's own
 * `staleTime` decides), and only if that read fails falls back to the saved copy as before.
 */
import type { EnsureQueryDataOptions, QueryClient, QueryKey } from "@tanstack/react-query";
import { firstPaintOnScreen } from "./holder";

export function loaderRead<TQueryFnData, TError = Error, TData = TQueryFnData, TQueryKey extends QueryKey = QueryKey>(
  queryClient: QueryClient,
  options: EnsureQueryDataOptions<TQueryFnData, TError, TData, TQueryKey>,
): Promise<TData> {
  if (!firstPaintOnScreen()) return queryClient.ensureQueryData(options);
  return queryClient.fetchQuery(options).catch(() => queryClient.ensureQueryData(options));
}
