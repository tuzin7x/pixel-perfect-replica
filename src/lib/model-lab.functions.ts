import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calibrationReport, chosenSideProbability, type CalibReport } from "@/lib/engine/calibration";
import { SHADOW_CHAMPION, SHADOW_CHALLENGERS } from "@/lib/engine/shadow-forecast";
import { labBoard, type LabEntry } from "@/lib/engine/lab-board";
import { modelLabel } from "@/lib/engine/model-agreement";

export type LabModel = LabEntry & { label: string };
export type ModelLab = { official: CalibReport; models: LabModel[]; challengers: number; checkedAt: string };

let cache: { at: number; data: ModelLab } | null = null;

/** Members' model lab: calibration of the ONE official bot (all recorded picks
 * combined, no per-tier public scores, no ROI) and the prospective record of
 * every model being tested. Aggregates only; cached 5 min per instance. */
export const getModelLab = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<ModelLab> => {
    if (cache && Date.now() - cache.at < 5 * 60_000) return cache.data;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const ops: any[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await db.from("pregame_opinions").select("team1_id,picked_team_id,outcome,inputs,settled_at")
        .in("outcome", ["won", "lost"]).order("settled_at", { ascending: true }).range(from, from + 999);
      ops.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const official = calibrationReport(ops.flatMap((o) => {
      const p1 = Number(o.inputs?.probability1);
      return Number.isFinite(p1) && p1 > 0 && p1 < 1 && o.picked_team_id
        ? [{ p: chosenSideProbability(p1, o.picked_team_id === o.team1_id), won: o.outcome === "won", at: o.settled_at }] : [];
    }));
    const rows: any[] = [];
    for (let from = 0; from < 40000; from += 1000) {
      const { data } = await db.from("shadow_forecasts")
        .select("id,match_id,model_version,model_role,team1_id,team2_id,format,scheduled_at,created_at,team1_prob,outcome,team1_won,settle_reason")
        .order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    // Closing price: last tradeable pre-kickoff snapshot (engine/lab-board.ts). Evaluation only.
    const snaps: any[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await db.from("market_kickoff_snapshots")
        .select("match_id,team1_id,team2_id,scheduled_at,observed_at,tradeable,team1_ask,team1_bid,team2_ask,team2_bid")
        .order("observed_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
      snaps.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    // Only metrics PAIRED with the official Elo; Bonferroni over the challengers.
    const models: LabModel[] = labBoard(rows, snaps, SHADOW_CHAMPION, SHADOW_CHALLENGERS).map((e) => ({
      ...e, label: e.champion ? "Elo oficial" : modelLabel(e.version).label,
    }));
    const data = { official, models, challengers: SHADOW_CHALLENGERS.length, checkedAt: new Date().toISOString() };
    cache = { at: Date.now(), data };
    return data;
  });
