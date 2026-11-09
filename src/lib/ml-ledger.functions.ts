import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mlLedgerStats, mlEvolution } from "@/lib/engine/ml-pick";

/** Signed-in: real (prospective) results of the ML model's recorded forecasts,
 * per family. Reads admin-only plumbing with the service role; returns counts only. */
export const getMlLedger = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const { data: vs, error } = await db.from("ml_model_versions").select("version,family,status,metrics,params,created_at");
    if (error) return { available: false as const };
    const fam = new Map<string, string>((vs ?? []).map((v: any) => [v.version, v.family]));
    if (!fam.size) return { available: true as const, families: [], pending: 0, display: null, activeVersions: 0 };
    const rows: any[] = [];
    for (let from = 0; from < 20_000; from += 1000) {
      const { data, error: e } = await db.from("shadow_forecasts").select("model_version,team1_prob,team1_won,outcome,settled_at")
        .in("model_version", [...fam.keys()]).in("outcome", ["settled", "pending"]).range(from, from + 999);
      if (e) throw new Error("Falha ao ler o histórico do modelo ML.");
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const settled = rows.filter(r => r.outcome === "settled" && typeof r.team1_won === "boolean");
    const LABEL: Record<string, string> = { lgbm: "LightGBM", logreg: "Regressão logística", lgbm_v2: "LightGBM + mapas/elenco", logreg_v2: "Logística + mapas/elenco" };
    const present = [...new Set([...fam.values()])].filter(f => f in LABEL);
    const families = present.map(f => ({ family: f, label: LABEL[f]!,
      ...mlLedgerStats(settled.filter(r => fam.get(r.model_version) === f).map(r => ({ team1_prob: Number(r.team1_prob), team1_won: r.team1_won }))),
      evolution: mlEvolution(settled.filter(r => fam.get(r.model_version) === f && r.settled_at).map(r => ({ team1_prob: Number(r.team1_prob), team1_won: r.team1_won, settled_at: r.settled_at }))) }));
    const { mlDisplayVersion } = await import("@/lib/ml-platform.server");
    const active = (vs ?? []).filter((v: any) => v.status === "champion" || v.status === "challenger");
    const shown = mlDisplayVersion(active);
    const sv: any = active.find((v: any) => v.version === shown);
    return { available: true as const, families, pending: rows.filter(r => r.outcome === "pending").length,
      display: sv ? { version: sv.version, family: sv.family, status: sv.status, testAccuracy: sv.metrics?.test?.accuracy ?? null,
        testLogloss: sv.metrics?.test?.logloss ?? null } : null, activeVersions: active.length };
  });
