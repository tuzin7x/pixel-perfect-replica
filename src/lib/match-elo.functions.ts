import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { MatchEloSlice } from "@/lib/elo-report-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i;
const idOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string" || !UUID.test(v)) throw new Error("Identificador inválido.");
  return v;
};

/** Freshness of the shared Elo report: the old client query's staleTime. Results
 * only move the ratings 24h after a series starts (ELO_RESULT_EMBARGO_MS). */
export const ELO_REPORT_CACHE_MS = 5 * 60_000;

/**
 * Match-page slice of the exploratory Elo report (performance review round 2,
 * 2026-11-09): the browser used to download the newest 5 000 fixtures in five
 * REST pages and run `buildEloReport` itself on every match page. The report is
 * built here once per ELO_REPORT_CACHE_MS from `matches` (readable by every
 * signed-in user, read with the caller's client, so the result is identical for
 * everyone) and kept in the shared cache; the response is only this fixture's
 * prediction, its two teams and the two counts.
 */
export const getMatchElo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string; team1Id?: string | null; team2Id?: string | null }) => {
    if (typeof input?.matchId !== "string" || !UUID.test(input.matchId)) throw new Error("Confronto inválido.");
    return { matchId: input.matchId, team1Id: idOrNull(input.team1Id), team2Id: idOrNull(input.team2Id) };
  })
  .handler(async ({ context, data }): Promise<MatchEloSlice> => {
    const { sharedCached } = await import("@/lib/shared-cache.server");
    const { loadEloReport, compactEloReport, eloSlice } = await import("@/lib/elo-report-view");
    const compact = await sharedCached("elo-report:v1", { ttlMs: ELO_REPORT_CACHE_MS },
      async () => compactEloReport(await loadEloReport(context.supabase)));
    return eloSlice(compact, data.matchId, data.team1Id, data.team2Id);
  });
