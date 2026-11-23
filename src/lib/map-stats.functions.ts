import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { teamMapStats, compareMapPools, vetoTendencies, activeMapPool, probableVeto, MAP_STATS_DAYS, type MapResultRow, type VetoRow } from "@/lib/engine/map-stats";
import { teamKey } from "@/lib/team-key";

/** Signed-in read: each team's map win rates over the 90 days before kickoff
 * (Liquipedia map results, matched by normalised team name). Display only. */
export const getMatchMapStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string }) => {
    if (!input || !/^[0-9a-f-]{36}$/i.test(input.matchId)) throw new Error("Partida inválida.");
    return input;
  })
  .handler(async ({ context, data }) => {
    const db: any = context.supabase;
    const { data: m, error } = await db.from("matches")
      .select("id,scheduled_at,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").eq("id", data.matchId).maybeSingle();
    if (error || !m) throw new Error("Partida não encontrada.");
    const kickoff = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
    const asOf = Math.min(Date.now(), Number.isFinite(kickoff) ? kickoff : Date.now());
    const n1 = m.team1?.name ?? "", n2 = m.team2?.name ?? "";
    // Shared per-isolate window (dossier-memo.server.ts; display only, <= ~12 min
    // behind): the old loop re-read every team's 90-day maps with OFFSET pages on
    // each match page view (DB incident 2026-11-09). Same rows and order.
    // Viewer-independent display payload (R33): shared across isolates for 10 min (owner 2026-11-23: the match
    // page waited ~2.7 s for this card on every visit). Same rows, same window, never a model input.
    const { sharedCached } = await import("@/lib/shared-cache.server");
    return sharedCached(`map-stats-v1:${data.matchId}`, { ttlMs: 10 * 60_000, staleMs: 2 * 3600_000 }, async () => {
    const { matchPageMapRows, matchPageVetoRows, dossierKeyOf } = await import("@/lib/dossier-memo.server");
    const fromMs = asOf - MAP_STATS_DAYS * 86400_000;
    let rows: MapResultRow[];
    try { rows = await matchPageMapRows(db, fromMs, asOf); }
    catch (e: any) {
      if (["42P01", "PGRST205"].includes(e?.code ?? "")) return { available: false as const };
      throw new Error("Falha ao ler estatísticas de mapas.");
    }
    const vetoes: VetoRow[] = await matchPageVetoRows(db, fromMs, asOf); // optional context: failure = []
    // One team identity: Liquipedia names resolve through team_aliases first.
    const keyOf = await dossierKeyOf(db);
    const a = teamMapStats(rows, teamKey(n1), keyOf, asOf, MAP_STATS_DAYS, n1);
    const b = teamMapStats(rows, teamKey(n2), keyOf, asOf, MAP_STATS_DAYS, n2);
    // Frequency tendency (display only, never a real veto, never a model input).
    const pool = activeMapPool(rows, asOf);
    return { available: true as const, asOf: new Date(asOf).toISOString(), totalRows: rows.length, team1: a, team2: b, compare: compareMapPools(a, b),
      veto1: vetoTendencies(vetoes, teamKey(n1), keyOf, asOf), veto2: vetoTendencies(vetoes, teamKey(n2), keyOf, asOf),
      probable1: probableVeto(a, pool, asOf), probable2: probableVeto(b, pool, asOf) };
    });
  });

/** Admin: run one bounded collection now (same gate and limits as the schedule). */
export const runLiquipediaMapCollection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { collectLiquipediaMaps } = await import("@/lib/liquipedia-maps.server");
    const r = await collectLiquipediaMaps(supabaseAdmin, { deadline: Date.now() + 20_000, maxRequests: 8 });
    const { liquipediaSourcePatch } = await import("@/lib/engine/sync-observability");
    const { applySourcePatch } = await import("@/lib/data-source-status.server");
    await applySourcePatch(supabaseAdmin, "liquipedia", liquipediaSourcePatch(r, new Date().toISOString()));
    return r;
  });
