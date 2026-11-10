/**
 * Called by the root route before every load. On the server, for a document request of
 * /painel or /partidas/<id>, it tries to prepare the server-rendered first paint (see
 * ./cookie.ts); on the browser it does nothing. It returns nothing (so nothing is serialised
 * into the page) and never throws: any failure leaves the request on the client-rendered path.
 */
import type { QueryClient } from "@tanstack/react-query";
import { createIsomorphicFn } from "@tanstack/react-start";
import { firstPaintTarget } from "./cookie";

export const prepareFirstPaint = createIsomorphicFn()
  .server(async (queryClient: QueryClient, pathname: string): Promise<void> => {
    try {
      if (!firstPaintTarget(pathname)) return;
      const { prepareServerFirstPaint } = await import("./prepare.server");
      await prepareServerFirstPaint(queryClient);
    } catch { /* client-rendered path */ }
  })
  .client(async (_queryClient: QueryClient, _pathname: string): Promise<void> => {});
