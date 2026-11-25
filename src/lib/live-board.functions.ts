import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Live map, rounds, series and chances of the live matches (owner 2026-11-25), for every approved account. */
export const getLiveBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readLiveBoard } = await import("./live-board.server");
    return readLiveBoard(supabaseAdmin as any);
  });

/** SVG card of one bot pick for the Resultados page (entry while open, result when finished), cached 30 s. */
export const getPickCard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    const id = String(i?.matchId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id };
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sharedCached } = await import("./shared-cache.server");
    const { pickCardSvg } = await import("./chart-jobs.server");
    return sharedCached(`pick-card-v1:${data.matchId}`, { ttlMs: 30_000, staleMs: 120_000 }, async () => ({ svg: await pickCardSvg(supabaseAdmin as any, data.matchId) }));
  });

/** Everything of one bot pick for the interactive panel of Resultados, cached 20 s. */
export const getPickDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    const id = String(i?.matchId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id };
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sharedCached } = await import("./shared-cache.server");
    const { pickDetail } = await import("./chart-jobs.server");
    return sharedCached(`pick-detail-v1:${data.matchId}`, { ttlMs: 20_000, staleMs: 120_000 }, () => pickDetail(supabaseAdmin as any, data.matchId));
  });
