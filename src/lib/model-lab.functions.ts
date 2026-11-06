import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calibrationReport, chosenSideProbability, type CalibReport } from "@/lib/engine/calibration";
import { shadowScoreboard, SHADOW_CHAMPION, SHADOW_CHALLENGERS } from "@/lib/engine/shadow-forecast";
import { modelLabel } from "@/lib/engine/model-agreement";

export type LabModel = {
  version: string; label: string; champion: boolean; settled: number; pending: number;
  accuracy: number | null; logLoss: number | null; brier: number | null;
  paired: number; deltaLogLoss: { mean: number; lower: number; upper: number } | null; status: string;
};
export type ModelLab = { official: CalibReport; models: LabModel[]; checkedAt: string };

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
    const metrics = (version: string) => {
      const mine = rows.filter((r) => r.model_version === version);
      const s = mine.filter((r) => r.outcome === "settled" && r.team1_won != null);
      let ll = 0, br = 0, ok = 0, dec = 0;
      for (const r of s) {
        const p = Math.min(0.99, Math.max(0.01, Number(r.team1_prob))), y = r.team1_won ? 1 : 0;
        ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); br += (p - y) ** 2;
        if (Number(r.team1_prob) !== 0.5) { dec++; if ((Number(r.team1_prob) > 0.5) === r.team1_won) ok++; }
      }
      return { settled: s.length, pending: mine.filter((r) => r.outcome === "pending").length,
        accuracy: dec ? ok / dec : null, logLoss: s.length ? ll / s.length : null, brier: s.length ? br / s.length : null };
    };
    const models: LabModel[] = [SHADOW_CHAMPION, ...SHADOW_CHALLENGERS].map((version) => {
      const champion = version === SHADOW_CHAMPION;
      const board = champion ? null : shadowScoreboard(rows, version, "desafiante");
      const a = board?.segments.ALL;
      const status = champion ? "modelo oficial" : !a || a.pairs < 150 ? `em teste (${a?.pairs ?? 0}/150 jogos)` :
        a.deltaLogLoss && a.deltaLogLoss.lower > 0 ? "melhor que o oficial (aguarda decisão)" : a.deltaLogLoss && a.deltaLogLoss.upper < 0 ? "pior que o oficial" : "empatado, segue em teste";
      return { version, label: champion ? "Elo oficial" : modelLabel(version).label, champion, ...metrics(version),
        paired: a?.pairs ?? 0, deltaLogLoss: a?.deltaLogLoss ?? null, status };
    });
    const data = { official, models, checkedAt: new Date().toISOString() };
    cache = { at: Date.now(), data };
    return data;
  });
