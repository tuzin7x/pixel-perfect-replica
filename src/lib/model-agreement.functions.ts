import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { type ModelVote } from "@/lib/engine/model-agreement";
import { votesFromRows } from "@/lib/engine/model-votes";

/** Signed-in read of every model forecast recorded BEFORE kickoff for one
 * fixture (shadow_forecasts is admin-only plumbing: service role, only the
 * recorded probabilities of this fixture leave the server). */
export const getModelVotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: { matchId: string }) => {
    if (typeof d?.matchId !== "string" || !/^[0-9a-f-]{36}$/i.test(d.matchId)) throw new Error("Partida inválida.");
    return d;
  })
  .handler(async ({ data }): Promise<ModelVote[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const [{ data: m }, { data: rows }] = await Promise.all([
      db.from("matches").select("team1_id,team2_id,scheduled_at").eq("id", data.matchId).maybeSingle(),
      db.from("shadow_forecasts").select("model_version,team1_prob,team1_id,team2_id,created_at,scheduled_at").eq("match_id", data.matchId).order("created_at", { ascending: true }).limit(50),
    ]);
    if (!m) return [];
    // Policy p7: an ML version votes only if it shares the shown ML version's `params.rev`
    // (the revision the family record evaluates); pre-revision ML forecasts never vote.
    const mlOk = await currentRevMlVersions(db);
    return votesFromRows(rows ?? [], m, mlOk);
  });

/** ML versions allowed to vote: every family's versions with the shown ML version's
 * `params.rev` (`currentRevVersions`, allFamilies). Registry unreadable -> none vote. */
async function currentRevMlVersions(db: any): Promise<Set<string>> {
  const { data, error } = await db.from("ml_model_versions").select("version,family,status,created_at,params").limit(2000);
  if (error || !data) return new Set();
  const { mlDisplayVersion } = await import("@/lib/ml-platform.server");
  const { currentRevVersions } = await import("@/lib/engine/ml-pick");
  const shown = mlDisplayVersion(data.filter((v: any) => v.status === "champion" || v.status === "challenger"));
  return new Set(currentRevVersions(data, shown, { allFamilies: true }));
}
