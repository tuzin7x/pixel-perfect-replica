import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calibrationReport, chosenSideProbability, type CalibReport, type CalibRow } from "@/lib/engine/calibration";
import { dataQualityIssues, type DqIssue } from "@/lib/engine/data-quality";

export type CalibGroup = { key: string; label: string; report: CalibReport };
export type ModelQuality = {
  official: CalibGroup[];
  byFormat: CalibGroup[];
  shadow: CalibGroup[];
  issues: DqIssue[];
  checkedAt: string;
};

const BASIS_LABEL: Record<string, string> = {
  all: "Todos os palpites", consensus: "Alta confiança", model: "Validado", moderate: "Moderado", ml: "Palpite ML",
};

/** Admin-only: live calibration of every recorded pick and shadow model, plus
 * the data-quality watchdog. Read-only; derived on read. */
export const getModelQuality = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ModelQuality> => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const now = Date.now();

    // Official ledger: settled picks with a recorded probability.
    const ops: any[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await db.from("pregame_opinions").select("match_id,team1_id,picked_team_id,basis,kind,outcome,inputs,settled_at")
        .in("outcome", ["won", "lost"]).order("settled_at", { ascending: true }).range(from, from + 999);
      ops.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const formats = new Map<string, string>();
    const ids = [...new Set(ops.map((o) => o.match_id))];
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await db.from("matches").select("id,format").in("id", ids.slice(i, i + 300));
      for (const m of data ?? []) formats.set(m.id, String(m.format ?? "").toUpperCase());
    }
    const rowsBy = new Map<string, CalibRow[]>();
    const fmtBy = new Map<string, CalibRow[]>();
    for (const o of ops) {
      const p1 = Number(o.inputs?.probability1);
      if (!Number.isFinite(p1) || p1 <= 0 || p1 >= 1 || !o.picked_team_id) continue;
      const row = { p: chosenSideProbability(p1, o.picked_team_id === o.team1_id), won: o.outcome === "won", at: o.settled_at };
      for (const k of ["all", o.basis ?? "model"]) rowsBy.set(k, [...(rowsBy.get(k) ?? []), row]);
      const f = formats.get(o.match_id) ?? "?";
      fmtBy.set(f, [...(fmtBy.get(f) ?? []), row]);
    }
    const official = ["all", "consensus", "model", "moderate", "ml"].filter((k) => rowsBy.has(k))
      .map((k) => ({ key: k, label: BASIS_LABEL[k] ?? k, report: calibrationReport(rowsBy.get(k)!) }));
    const byFormat = ["BO1", "BO3", "BO5"].filter((k) => fmtBy.has(k)).map((k) => ({ key: k, label: k, report: calibrationReport(fmtBy.get(k)!) }));

    // Shadow models: probability of the side each model favours.
    const sh: any[] = [];
    for (let from = 0; from < 40000; from += 1000) {
      const { data } = await db.from("shadow_forecasts").select("model_version,team1_prob,team1_won,settled_at")
        .eq("outcome", "settled").order("settled_at", { ascending: true }).range(from, from + 999);
      sh.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const shBy = new Map<string, CalibRow[]>();
    for (const r of sh) {
      const p1 = Number(r.team1_prob);
      if (!Number.isFinite(p1) || r.team1_won == null) continue;
      const fav1 = p1 >= 0.5;
      shBy.set(r.model_version, [...(shBy.get(r.model_version) ?? []), { p: fav1 ? p1 : 1 - p1, won: fav1 === r.team1_won, at: r.settled_at }]);
    }
    const shadow = [...shBy].map(([k, rows]) => ({ key: k, label: k, report: calibrationReport(rows) }))
      .sort((a, b) => a.key.localeCompare(b.key));

    // Data-quality watchdog over the last 14 days and next 2 days of fixtures.
    const { data: matches } = await db.from("matches")
      .select("id,status,scheduled_at,format,team1_id,team2_id,team1_score,team2_score,fetched_at")
      .gte("scheduled_at", new Date(now - 14 * 86400_000).toISOString())
      .lte("scheduled_at", new Date(now + 2 * 86400_000).toISOString()).limit(10000);
    const { data: aliases } = await db.from("team_aliases").select("source,alias,team_id").limit(20000);
    const last = async (table: string, col: string) => {
      const { data } = await db.from(table).select(col).order(col, { ascending: false }).limit(1);
      return (data?.[0]?.[col] as string | undefined) ?? null;
    };
    const [feed, ticks, maps, shadowLast, opinions] = await Promise.all([
      last("matches", "fetched_at"), last("polymarket_odds_ticks", "observed_at"), last("liquipedia_map_results", "fetched_at"),
      last("shadow_forecasts", "created_at"), last("pregame_opinions", "recorded_at"),
    ]);
    const issues = dataQualityIssues({
      matches: matches ?? [], aliases: aliases ?? [], now,
      sources: [
        { name: "Feed de partidas (PandaScore)", last: feed, maxHours: 1 },
        { name: "Série de odds (Polymarket)", last: ticks, maxHours: 6 },
        { name: "Mapas (Liquipedia)", last: maps, maxHours: 48 },
        { name: "Previsões sombra", last: shadowLast, maxHours: 12 },
        { name: "Palpites registrados", last: opinions, maxHours: 24 },
      ],
    });
    return { official, byFormat, shadow, issues, checkedAt: new Date(now).toISOString() };
  });
