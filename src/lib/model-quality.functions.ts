import { createServerFn } from "@tanstack/react-start";
import { SINGLE_MODEL } from "@/lib/engine/single-model";
import { paperCoverage, type PaperCoverage } from "@/lib/engine/value-ledger";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calibrationReport, chosenSideProbability, policyRank, type CalibReport, type CalibRow } from "@/lib/engine/calibration";
import { dataQualityIssues, type DqIssue } from "@/lib/engine/data-quality";
import retroRef from "@/lib/research/retro-reference.json";

/** Pick policy in force since 2026-11-06 (moderate/consensus/ML tiers, >= 58-60%, agreement gate). */
const CURRENT_POLICY_SINCE = "2026-11-06T00:00:00Z";
/** Rule regime shown beside the total: records frozen with `inputs.policyVersion` >= p5 (auditor review 2026-11-09). */
export const POLICY_REGIME_MIN = 5;
/** Prospective ML rows are grouped by family (every version is a real forecast). */
export function mlFamily(version: string): string | null {
  const m = /^(lgbm-v2|lgbm|logreg-v2|logreg)-\d{8}-/.exec(version);
  return m ? m[1]! : null;
}

export type RetroRef = { n: number; accuracy: number | null; logLoss: number | null; source: string };
export type CalibGroup = { key: string; label: string; report: CalibReport; note?: string; retro?: RetroRef | null | undefined; versions?: number | undefined };
export type ModelQuality = {
  official: CalibGroup[];
  byFormat: CalibGroup[];
  shadow: CalibGroup[];
  issues: DqIssue[];
  /** CLV at the market price when each pick was recorded (admin only). */
  clv: { key: string; label: string; n: number; avg: number | null; beatShare: number | null }[];
  /** Official picks (kickoff since the live-book paper ledger started) that got a paper entry, and why not. */
  paperCoverage: PaperCoverage | null;
  /** fin-v1 prospective cohort (pre-registered 2026-11-14): settled picks with a frozen verdict; entries of
   * the primary cell vs every priced pick of the SAME cohort, net of the fee, R47 close. Admin only. */
  financial: FinCohortView | null;
  checkedAt: string;
};

export type FinCohortView = {
  picks: number;
  primary: import("@/lib/engine/financial-metrics").FinMetrics;
  allPicks: import("@/lib/engine/financial-metrics").FinMetrics;
  grid: { id: string; metrics: import("@/lib/engine/financial-metrics").FinMetrics }[];
};

/** The live-book paper ledger started on 2026-11-09 (~02:40 UTC); coverage is measured from then. */
const PAPER_LIVE_SINCE = "2026-11-09T02:40:00Z";

const BASIS_LABEL: Record<string, string> = {
  all: "Todos os palpites", consensus: "Alta confiança", model: "Validado", moderate: "Moderado", ml: "Palpite ML", ensemble: "Palpite ensemble", lean: "Inclinação (p11)",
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
      const { data } = await db.from("pregame_opinions").select("match_id,team1_id,picked_team_id,basis,kind,outcome,inputs,settled_at,recorded_at")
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
      const policy = o.recorded_at >= CURRENT_POLICY_SINCE ? "policy_current" : "policy_old";
      const regime = (policyRank(o.inputs) ?? 0) >= POLICY_REGIME_MIN ? ["policy_p5"] : [];
      for (const k of ["all", ...regime, policy, o.basis ?? "model"]) rowsBy.set(k, [...(rowsBy.get(k) ?? []), row]);
      const f = formats.get(o.match_id) ?? "?";
      fmtBy.set(f, [...(fmtBy.get(f) ?? []), row]);
    }
    const pol = retroRef.policies;
    const official: CalibGroup[] = [
      { key: "all", label: BASIS_LABEL.all!, report: calibrationReport(rowsBy.get("all") ?? []) },
      { key: "policy_p5", label: `Regras p${POLICY_REGIME_MIN}+ (versão gravada)`, report: calibrationReport(rowsBy.get("policy_p5") ?? []),
        note: `Só os registros com inputs.policyVersion ≥ p${POLICY_REGIME_MIN} (regras de 09/11 em diante), separados por versão de regra e não por data. Acerto com IC95 de Wilson.` },
      { key: "policy_current", label: "Regras atuais (desde 06/11)", report: calibrationReport(rowsBy.get("policy_current") ?? []),
        note: "Palpites com as regras novas (≥ 58–60%, Alta confiança, Moderado, ML e filtro de concordância).",
        retro: { n: pol.current.n, accuracy: pol.current.hit, logLoss: null, source: pol.current.label } },
      { key: "policy_old", label: "Regras antigas (até 05/11)", report: calibrationReport(rowsBy.get("policy_old") ?? []),
        note: "Palpites antigos, a maioria entre 50% e 60%; essa política já foi substituída.",
        retro: { n: pol.old.n, accuracy: pol.old.hit, logLoss: null, source: pol.old.label } },
      ...["consensus", "model", "moderate", "ml", "ensemble", "lean"].filter((k) => rowsBy.has(k))
        .map((k) => ({ key: k, label: BASIS_LABEL[k] ?? k, report: calibrationReport(rowsBy.get(k)!) })),
    ];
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
    const famVersions = new Map<string, Set<string>>();
    for (const r of sh) {
      const p1 = Number(r.team1_prob);
      if (!Number.isFinite(p1) || r.team1_won == null) continue;
      const fav1 = p1 >= 0.5;
      const fam = mlFamily(r.model_version);
      const key = fam ? "ml:" + fam : r.model_version;
      if (fam) famVersions.set(key, (famVersions.get(key) ?? new Set()).add(r.model_version));
      shBy.set(key, [...(shBy.get(key) ?? []), { p: fav1 ? p1 : 1 - p1, won: fav1 === r.team1_won, at: r.settled_at }]);
    }
    // Retrospective reference: frozen study results, and for ML the newest
    // version's held-out test metrics (n ~3.000). Labelled as retrospective.
    const mlRetro = new Map<string, RetroRef>();
    try {
      const { data: vs } = await db.from("ml_model_versions").select("version,family,metrics,created_at").order("created_at", { ascending: false }).limit(50);
      for (const v of vs ?? []) {
        const fam = mlFamily(v.version), t = v.metrics?.test;
        if (fam && t && !mlRetro.has("ml:" + fam)) mlRetro.set("ml:" + fam, { n: Number(t.n) || 0, accuracy: t.accuracy ?? null, logLoss: t.logloss ?? null, source: "teste retrospectivo de " + v.version });
      }
    } catch { /* optional */ }
    const models = retroRef.models as Record<string, RetroRef>;
    const shadow: CalibGroup[] = [...shBy].map(([k, rows]) => ({
      key: k, label: k.startsWith("ml:") ? `ML ${k.slice(3)} (todas as versões)` : k, report: calibrationReport(rows),
      versions: famVersions.get(k)?.size, retro: k.startsWith("ml:") ? mlRetro.get(k) ?? null : models[k] ?? null,
    })).sort((a, b) => b.report.n - a.report.n);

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
    const [feed, ticks, maps, shadowLast, opinions, mlPredict] = await Promise.all([
      last("matches", "fetched_at"), last("polymarket_odds_ticks", "observed_at"), last("liquipedia_map_results", "fetched_at"),
      last("shadow_forecasts", "created_at"), last("pregame_opinions", "recorded_at"),
      db.from("ml_runs").select("started_at").eq("kind", "predict").eq("status", "success").order("started_at", { ascending: false }).limit(1)
        .then((r: any) => (r.data?.[0]?.started_at as string | undefined) ?? null),
    ]);
    const issues = dataQualityIssues({
      matches: matches ?? [], aliases: aliases ?? [], now,
      sources: [
        { name: "Feed de partidas (PandaScore)", last: feed, maxHours: 1 },
        { name: "Série de odds (Polymarket)", last: ticks, maxHours: 6 },
        { name: "Mapas (Liquipedia)", last: maps, maxHours: 48 },
        { name: "Previsões sombra", last: shadowLast, maxHours: 12 },
        { name: "Palpites registrados", last: opinions, maxHours: 24 },
        // ML predict every 2 h (backup dispatcher at > 130 min): alert past 3 h.
        // p12 (owner, 2026-11-15): the ML is switched off; its freshness is no longer a health signal.
        ...(SINGLE_MODEL ? [] : [{ name: "Previsão ML (predict a cada 2 h)", last: mlPredict, maxHours: 3 }]),
      ],
    });
    // LINE MOVEMENT (not CLV): chosen side's book midpoint at recording vs the last real midpoint before
    // kickoff (14 days). The CLV against the R47 close, net of the fee, is the history endpoint's admin tile.
    const clvRows: { basis: string; v: number }[] = [];
    try {
      const { pickClvFromTicks } = await import("@/lib/engine/clv");
      const { data: recent } = await db.from("pregame_opinions").select("match_id,team1_id,picked_team_id,basis,recorded_at,scheduled_at")
        .not("picked_team_id", "is", null).gte("scheduled_at", new Date(now - 14 * 86400_000).toISOString())
        .lt("scheduled_at", new Date(now).toISOString()).limit(3000);
      const list = recent ?? [];
      for (let i = 0; i < list.length; i += 100) {
        const chunk = list.slice(i, i + 100);
        const { data: ticks } = await db.from("polymarket_odds_ticks").select("match_id,observed_at,team1_id,team1_ask,team2_ask,team1_bid,team2_bid")
          .in("match_id", chunk.map((o: any) => o.match_id)).order("observed_at", { ascending: true }).limit(20000);
        const by = new Map<string, any[]>();
        for (const t of ticks ?? []) by.set(t.match_id, [...(by.get(t.match_id) ?? []), t]);
        for (const o of chunk) {
          const ts = (by.get(o.match_id) ?? []).map((t: any) => {
            const one = o.picked_team_id === t.team1_id;
            const num = (x: unknown) => (x == null ? null : Number(x));
            return { at: Date.parse(t.observed_at), bid: num(one ? t.team1_bid : t.team2_bid), ask: num(one ? t.team1_ask : t.team2_ask) };
          });
          const v = pickClvFromTicks(ts, Date.parse(o.recorded_at), Date.parse(o.scheduled_at));
          if (v != null && Number.isFinite(v)) clvRows.push({ basis: o.basis ?? "model", v });
        }
      }
    } catch { /* CLV is optional */ }
    const clvGroup = (key: string, xs: number[]) => ({ key, label: BASIS_LABEL[key] ?? key, n: xs.length,
      avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, beatShare: xs.length ? xs.filter((x) => x > 0).length / xs.length : null });
    const clv = [clvGroup("all", clvRows.map((r) => r.v)),
      ...["consensus", "model", "moderate", "ml", "ensemble", "lean"].map((k) => clvGroup(k, clvRows.filter((r) => r.basis === k).map((r) => r.v))).filter((g) => g.n > 0)];
    let coverage: PaperCoverage | null = null;
    try {
      const { data: ops } = await db.from("pregame_opinions").select("id,match_id")
        .eq("kind", "recorded_model").not("picked_team_id", "is", null)
        .in("basis", ["model", "moderate", "consensus", "ml", "ensemble", "lean"])
        .gte("recorded_at", PAPER_LIVE_SINCE).lte("scheduled_at", new Date(now).toISOString()).limit(2000);
      const ids = (ops ?? []).map((o: any) => o.id), mids = [...new Set((ops ?? []).map((o: any) => o.match_id))];
      if (ids.length) {
        const [{ data: paper }, { data: ms }, { data: ticks }] = await Promise.all([
          db.from("value_bets_paper").select("opinion_id").eq("entry_policy", "first_sight").in("opinion_id", ids),
          db.from("matches").select("id,status").in("id", mids),
          db.from("polymarket_odds_ticks").select("match_id").in("match_id", mids).limit(20000),
        ]);
        const has = new Set((paper ?? []).map((p: any) => p.opinion_id));
        const st = new Map((ms ?? []).map((m: any) => [m.id, m.status]));
        const tk = new Map<string, number>();
        for (const t of ticks ?? []) tk.set(t.match_id, (tk.get(t.match_id) ?? 0) + 1);
        coverage = paperCoverage((ops ?? []).map((o: any) => ({ hasPaper: has.has(o.id), status: String(st.get(o.match_id) ?? ""), ticks: tk.get(o.match_id) ?? 0 })));
      }
    } catch { coverage = null; }
    let financial: FinCohortView | null = null;
    try {
      const { parseFinVerdict, FIN_GRID } = await import("@/lib/engine/financial-eligibility");
      const { finCohortMetrics, FIN_GRID_LEVEL } = await import("@/lib/engine/financial-metrics");
      const withFin = ops.map((o) => ({ o, f: parseFinVerdict(o.inputs?.financial) }))
        .filter((x): x is { o: any; f: NonNullable<ReturnType<typeof parseFinVerdict>> } => !!x.f && !!x.o.picked_team_id && typeof x.f.ask === "number");
      if (withFin.length) {
        const { loadMarketCloses } = await import("@/lib/market-close.server");
        const { closePForTeam } = await import("@/lib/engine/market-close");
        const closes = await loadMarketCloses(db, withFin.map((x) => x.o.match_id));
        const row = (x: (typeof withFin)[number]) => ({ recordedAt: x.o.recorded_at, outcome: x.o.outcome, ask: x.f.ask as number,
          closeFair: closePForTeam(closes.get(x.o.match_id), x.o.picked_team_id) });
        const picks = withFin.length;
        financial = {
          picks,
          primary: finCohortMetrics(withFin.filter((x) => x.f.eligible).map(row), { picks }),
          allPicks: finCohortMetrics(withFin.map(row), { picks }),
          grid: FIN_GRID.map((c) => ({ id: c.id, metrics: finCohortMetrics(withFin.filter((x) => x.f.grid?.[c.id] === true).map(row), { picks, level: FIN_GRID_LEVEL }) })),
        };
      }
    } catch { financial = null; }
    return { official, byFormat, shadow, issues, clv, paperCoverage: coverage, financial, checkedAt: new Date(now).toISOString() };
  });
