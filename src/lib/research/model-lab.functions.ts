import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calibrationReport, chosenSideProbability, type CalibReport } from "@/lib/engine/calibration";
import { SHADOW_CHAMPION, SHADOW_CHALLENGERS } from "@/lib/engine/shadow-forecast";
import { labBoard, type LabEntry } from "@/lib/engine/lab-board";
import { modelLabel } from "@/lib/engine/model-agreement";
import { closeSourceCounts, type ClosingSource } from "@/lib/engine/market-close";
import { isMarketReference } from "@/lib/engine/market-correction-shadow";

export type LabModel = LabEntry & { label: string };
export type ModelLab = { official: CalibReport; models: LabModel[]; challengers: number;
  /** Closing prices used for "vs fechamento": tick close vs labelled T-30 fallback. */
  closeSources: Record<ClosingSource, number>; checkedAt: string };


/** Reads pages ordered by a unique key; at the cap it FAILS with a visible error instead of
 * silently scoring a truncated sample (quant review round 2). Exported for tests. */
export async function pageStrict(q: () => any, max: number, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    if (from >= max) throw new Error(`Laboratório de modelos: ${what} acima do teto de ${max} linhas; os números não foram calculados para não cortar a amostra em silêncio.`);
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(`Laboratório de modelos: falha ao ler ${what}.`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Members' model lab: calibration of the ONE official bot (all recorded picks
 * combined, no per-tier public scores, no ROI) and the prospective record of
 * every model being tested. Aggregates only; cached 5 min (per isolate + `shared_cache`). */
export const getModelLab = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<ModelLab> => {
    // Identical for every member (service-role aggregates): shared by every isolate (performance review round 2).
    const { sharedCached } = await import("@/lib/shared-cache.server");
    return sharedCached("model_lab:v2", { ttlMs: 5 * 60_000, staleMs: 30 * 60_000 }, async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const ops = await pageStrict(() => db.from("pregame_opinions").select("id,team1_id,picked_team_id,outcome,inputs,settled_at")
      .in("outcome", ["won", "lost"]).order("settled_at", { ascending: true }).order("id", { ascending: true }), 20_000, "palpites liquidados");
    const official = calibrationReport(ops.flatMap((o) => {
      const p1 = Number(o.inputs?.probability1);
      return Number.isFinite(p1) && p1 > 0 && p1 < 1 && o.picked_team_id
        ? [{ p: chosenSideProbability(p1, o.picked_team_id === o.team1_id), won: o.outcome === "won", at: o.settled_at }] : [];
    }));
    // Only the champion and the registered challengers (no ML or retired rows), settled or pending.
    const versions = [SHADOW_CHAMPION, ...SHADOW_CHALLENGERS];
    const rows = await pageStrict(() => db.from("shadow_forecasts")
      .select("id,match_id,model_version,team1_id,team2_id,scheduled_at,created_at,team1_prob,outcome,team1_won")
      .in("model_version", versions).in("outcome", ["settled", "pending"])
      .order("created_at", { ascending: true }).order("id", { ascending: true }), 40_000, "previsões gravadas");
    // Closing price (engine/market-close.ts): only for fixtures the champion settled. Evaluation only.
    const { loadMarketCloses } = await import("@/lib/market-close.server");
    const settledIds = [...new Set<string>(rows.filter((r) => r.model_version === SHADOW_CHAMPION && r.outcome === "settled").map((r) => r.match_id))];
    const closes = await loadMarketCloses(db, settledIds);
    // Only metrics PAIRED with the official Elo; Bonferroni over the promotable challengers.
    const models: LabModel[] = labBoard(rows, closes, SHADOW_CHAMPION, SHADOW_CHALLENGERS).map((e) => ({
      ...e, label: e.champion ? "Elo oficial" : modelLabel(e.version).label,
    }));
    const data = { official, models, challengers: SHADOW_CHALLENGERS.filter((v) => !isMarketReference(v)).length,
      closeSources: closeSourceCounts(closes.values()), checkedAt: new Date().toISOString() };
    return data;
    });
  });
