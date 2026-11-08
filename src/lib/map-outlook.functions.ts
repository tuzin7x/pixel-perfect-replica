import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SHADOW_CHAMPION, SHADOW_MAP_V2_VERSION } from "@/lib/engine/shadow-forecast";
import { researchDisplayGate, type DisplayGate } from "@/lib/engine/research-display-gate";

export type MapOutlook = {
  version: string; recordedAt: string; format: string; team1Prob: number;
  scores: { a: number; b: number; p: number }[]; mapProbs: Record<string, number>; pool: string[];
  mapsTeam1: number; mapsTeam2: number;
} | null;

let gateCache: { at: number; gate: DisplayGate } | null = null;

/** map-v2 is shown only once its prospective record beats the registered Elo
 * (`researchDisplayGate`); aggregate read, cached 30 min per instance. */
async function mapV2Gate(db: any): Promise<DisplayGate> {
  if (gateCache && Date.now() - gateCache.at < 30 * 60_000) return gateCache.gate;
  const read = async (version: string) => {
    const { data, error } = await db.from("shadow_forecasts").select("match_id,team1_prob,team1_won")
      .eq("model_version", version).eq("outcome", "settled").not("team1_won", "is", null).limit(5000);
    if (error) throw error;
    return (data ?? []).map((r: any) => ({ matchId: r.match_id, p: Number(r.team1_prob), team1Won: r.team1_won === true }));
  };
  const gate = researchDisplayGate(await read(SHADOW_MAP_V2_VERSION), await read(SHADOW_CHAMPION));
  gateCache = { at: Date.now(), gate };
  return gate;
}

/** Signed-in read of the map-v2 research forecast recorded before kickoff.
 * shadow_forecasts is admin-only plumbing, so it is read with the service
 * role and only the recorded numbers for this one fixture leave the server. */
export const getMapOutlook = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: { matchId: string }) => {
    if (typeof d?.matchId !== "string" || !/^[0-9a-f-]{36}$/i.test(d.matchId)) throw new Error("Partida inválida.");
    return d;
  })
  .handler(async ({ data }): Promise<MapOutlook> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    if (!(await mapV2Gate(db)).visible) return null;
    const { data: row } = await db.from("shadow_forecasts").select("created_at,format,team1_prob,inputs,coverage,team1_id")
      .eq("match_id", data.matchId).eq("model_version", SHADOW_MAP_V2_VERSION).maybeSingle();
    if (!row) return null;
    const { data: m } = await db.from("matches").select("team1_id").eq("id", data.matchId).maybeSingle();
    // Orientation: the stored forecast is for the fixture's team1 at record time.
    if (!m || m.team1_id !== row.team1_id) return null;
    const inp = row.inputs ?? {};
    return {
      version: SHADOW_MAP_V2_VERSION, recordedAt: row.created_at, format: row.format, team1Prob: Number(row.team1_prob),
      scores: Array.isArray(inp.scores) ? inp.scores : [], mapProbs: inp.mapProbs ?? {}, pool: Array.isArray(inp.pool) ? inp.pool : [],
      mapsTeam1: Number(row.coverage?.mapsTeam1 ?? 0), mapsTeam2: Number(row.coverage?.mapsTeam2 ?? 0),
    };
  });
