import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { teamMapStats, compareMapPools, vetoTendencies, MAP_STATS_DAYS, type MapResultRow, type VetoRow } from "@/lib/engine/map-stats";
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
    const rows: MapResultRow[] = [];
    for (let from = 0; from < 20_000; from += 1000) {
      const { data: page, error: e } = await db.from("liquipedia_map_results")
        .select("played_at,team1_name,team2_name,map_name,score1,score2")
        .gte("played_at", new Date(asOf - MAP_STATS_DAYS * 86400_000).toISOString()).lt("played_at", new Date(asOf).toISOString())
        .order("played_at", { ascending: false }).range(from, from + 999);
      if (e) {
        if (["42P01", "PGRST205"].includes(e.code ?? "")) return { available: false as const };
        throw new Error("Falha ao ler estatísticas de mapas.");
      }
      rows.push(...(page ?? []));
      if (!page || page.length < 1000) break;
    }
    const vetoes: VetoRow[] = [];
    for (let from = 0; from < 20_000; from += 1000) {
      const { data: page, error: e } = await db.from("liquipedia_map_vetoes").select("played_at,team_name,action,map_name,match_key")
        .gte("played_at", new Date(asOf - MAP_STATS_DAYS * 86400_000).toISOString()).lt("played_at", new Date(asOf).toISOString())
        .order("played_at", { ascending: false }).range(from, from + 999);
      if (e) break; // vetoes are optional context
      vetoes.push(...(page ?? []));
      if (!page || page.length < 1000) break;
    }
    // One team identity: Liquipedia names resolve through team_aliases first.
    const { loadLiquipediaKeyOf } = await import("@/lib/team-identity.server");
    const keyOf = await loadLiquipediaKeyOf(db);
    const a = teamMapStats(rows, teamKey(n1), keyOf, asOf, MAP_STATS_DAYS, n1);
    const b = teamMapStats(rows, teamKey(n2), keyOf, asOf, MAP_STATS_DAYS, n2);
    return { available: true as const, asOf: new Date(asOf).toISOString(), totalRows: rows.length, team1: a, team2: b, compare: compareMapPools(a, b),
      veto1: vetoTendencies(vetoes, teamKey(n1), keyOf, asOf), veto2: vetoTendencies(vetoes, teamKey(n2), keyOf, asOf) };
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
