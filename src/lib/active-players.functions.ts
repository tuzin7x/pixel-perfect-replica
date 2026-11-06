import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function admin(context: any) {
  const { data } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!data) throw new Error("Acesso restrito a administradores.");
}

/** Admin: import current rosters of active teams (last 90 days) from PandaScore, bounded. */
export const runActiveRosterImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await admin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { importActiveRosters } = await import("@/lib/engine/pandascore-rosters.server");
    return importActiveRosters(supabaseAdmin, { deadline: Date.now() + 25_000, maxTeams: 200 });
  });

/** Admin: run several bounded FACEIT discovery batches (SteamID-verified links only). */
export const runFaceitDiscoveryBurst = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await admin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { discoverFaceitPlayerCandidates } = await import("@/lib/engine/faceit-discovery.server");
    const deadline = Date.now() + 28_000;
    const total = { batches: 0, scanned: 0, verified: 0, candidates: 0, alreadyLinked: 0, failures: 0, reason: null as string | null };
    while (Date.now() < deadline - 16_000 && total.batches < 4) {
      const r = await discoverFaceitPlayerCandidates(supabaseAdmin, { regularLimit: 6, priorityLimit: 6 });
      total.batches++; total.scanned += r.scanned; total.verified += r.automaticallyVerified; total.candidates += r.candidatesFound;
      total.alreadyLinked += r.alreadyLinked; total.failures += r.failures; total.reason = r.reason;
      if (r.reason || r.scanned === 0) break;
    }
    const { autoLinkPendingCandidates, discoverByTeammates } = await import("@/lib/engine/faceit-autolink.server");
    const pending = await autoLinkPendingCandidates(supabaseAdmin, { deadline, max: 25 }).catch(() => ({ checked: 0, linked: 0 }));
    const mates = Date.now() < deadline - 6_000 ? await discoverByTeammates(supabaseAdmin, { deadline, maxTeams: 6 }).catch(() => ({ teams: 0, linked: 0, requests: 0 })) : { teams: 0, linked: 0, requests: 0 };
    return { ...total, pendingChecked: pending.checked, pendingLinked: pending.linked, teammateTeams: mates.teams, teammateLinked: mates.linked };
  });

/** Admin: coverage of active players (rosters of teams with a fixture in 90 days). */
export const getActivePlayerCoverage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await admin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const { data: logs } = await db.from("data_sync_logs").select("started_at,details").eq("job_type", "active_roster_import").order("started_at", { ascending: false }).limit(1);
    const { data: faceitRuns } = await db.from("data_sync_logs").select("started_at,status,items_fetched,items_upserted,error_message")
      .eq("source_id", "faceit").eq("job_type", "faceit_auto_verify_job")
      .order("started_at", { ascending: false }).limit(1);
    const { count: linked } = await db.from("external_ids").select("id", { count: "exact", head: true }).eq("source_id", "faceit").eq("entity_type", "player");
    const { count: players } = await db.from("players").select("id", { count: "exact", head: true });
    const { count: pending } = await db.from("faceit_player_candidates").select("id", { count: "exact", head: true }).eq("status", "pending");
    return { players: players ?? 0, faceitLinked: linked ?? 0, pendingCandidates: pending ?? 0, lastImport: logs?.[0] ?? null, lastFaceitRun: faceitRuns?.[0] ?? null };
  });
