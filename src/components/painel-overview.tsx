import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, CheckCircle2, Flame, XCircle, CalendarDays, ChevronRight, Crosshair, Hourglass, Layers, Swords, Trophy, Zap } from "lucide-react";
import { getValveRanking } from "@/lib/valve-ranking.functions";
import { teamsQuery } from "@/lib/queries";
import { teamKey } from "@/lib/team-key";
import { getPregameOpinionHistory } from "@/lib/pregame-opinions.functions";
import { getMlLedger } from "@/lib/ml-ledger.functions";
import { formatDateTime } from "@/lib/format";
import { useProfileCard } from "@/lib/use-social";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const fmtPct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";

/** Same cache key as BotPerformanceCard: one request feeds both. */
function useBotLedger() {
  const fetch = useServerFn(getPregameOpinionHistory);
  return useQuery({
    queryKey: ["pregame_opinions_v2", "all", "all", 0, "all", "all", "", null, null],
    queryFn: () => fetch({ data: { period: "all", status: "all", page: 0 } }),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 0,
  });
}

function Kpi({ icon: Icon, tone, label, value, sub, subTone }: {
  icon: typeof Crosshair; tone: "violet" | "green" | "pink" | "cyan"; label: string; value: string; sub: string; subTone?: string;
}) {
  const c = tone === "green" ? "text-success bg-success/12 ring-success/35 shadow-[0_0_16px_-4px_var(--success)]"
    : tone === "cyan" ? "text-cyan-300 bg-cyan-500/12 ring-cyan-400/40 shadow-[0_0_16px_-4px_#22d3ee]"
    : tone === "pink" ? "text-fuchsia-300 bg-fuchsia-500/12 ring-fuchsia-400/35 shadow-[0_0_16px_-4px_#e879f9]"
    : "text-primary-glow bg-primary/15 ring-primary/40 shadow-[0_0_16px_-4px_var(--primary)]";
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-card/85 p-3.5 backdrop-blur" title={`${label}: ${value} · ${sub}`}>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl ring-1", c)}>
        <Icon className="size-5 drop-shadow-[0_0_4px_currentColor]" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
        <span className="block whitespace-nowrap font-display text-xl font-extrabold tabular-nums tracking-tight">{value}</span>
        <span className={cn("block truncate text-[11px]", subTone ?? "text-muted-foreground")}>{sub}</span>
      </span>
    </div>
  );
}

/** Greeting + 4 KPI cards. Every number is the real ledger (never a placeholder). */
export type PickHighlight = { matchId: string; when: string; pick: string; opponent: string; percent: number | null; kind: string; tournament: string | null };

export function PainelOverview({ liveCount, upcomingCount, highlights = [] }: { liveCount: number; upcomingCount: number; highlights?: PickHighlight[] }) {
  const nick = useProfileCard().data?.nickname;
  const q = useBotLedger();
  const st = q.data?.ready ? q.data.stats : null;
  const bo3 = (q.data?.byFormat ?? []).find((f) => f.format === "BO3");
  const hc = (q.data?.ready ? q.data.byKind : []).find((k) => k.kind === "consensus")?.stats;
  const el = (q.data?.ready ? q.data.byKind : []).find((k) => k.kind === "consensus_elite")?.stats;
  return (
    <section aria-label="Resumo" className="mb-5">
      <h1 className="text-2xl font-bold tracking-tight md:text-[28px]">
        Olá{nick ? `, ${nick}` : ""} <span aria-hidden="true">👋</span>
      </h1>
      <p className="mt-1 text-sm text-muted-foreground md:text-[15px]">
        Bem-vindo ao 7x Intelligence. Análises, previsões e estatísticas profissionais de CS2.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {q.isPending ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[92px] rounded-xl" />)
        ) : (
          <>
            <Kpi icon={Crosshair} tone="violet" label="WinRate do Bot" value={fmtPct(st?.winrate)}
              sub={st ? `${st.resolved} resolvidos` : "Indisponível agora"} />
            <Kpi icon={Swords} tone="green" label="Resultado" value={st ? `${st.won}V·${st.lost}D` : "—"}
              sub={bo3 && bo3.won + bo3.lost > 0 ? `BO3 ${fmtPct(bo3.won / (bo3.won + bo3.lost))}` : "Por formato no Bot WinRate"}
              subTone="text-success" />
            <Kpi icon={Zap} tone="cyan" label="Alta confiança"
              value={hc && hc.won + hc.lost > 0 ? fmtPct(hc.won / (hc.won + hc.lost)) : "—"}
              sub={hc && hc.won + hc.lost > 0
                ? `${hc.won}V·${hc.lost}D` + (el && el.won + el.lost > 0 ? ` · Elite ${fmtPct(el.won / (el.won + el.lost))}` : " · 2 modelos")
                : "2 modelos concordam · backtest ~71%"}
              subTone="text-cyan-300" />
            <Kpi icon={CalendarDays} tone="pink" label="Próximas" value={String(upcomingCount)}
              sub={liveCount ? `${liveCount} ao vivo agora` : "nenhuma ao vivo"} />
          </>
        )}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HighlightsCard items={highlights} />
        <RecentResultsCard rows={(q.data?.ready ? q.data.rows : []) as any[]} />
      </div>
    </section>
  );
}

const KIND_STYLE: Record<string, string> = {
  consensus: "text-cyan-300 bg-cyan-500/12 ring-cyan-400/40", validated: "text-success bg-success/12 ring-success/40",
  moderate: "text-amber-300 bg-amber-500/12 ring-amber-400/40", ml: "text-fuchsia-300 bg-fuchsia-500/12 ring-fuchsia-400/40",
};
const KIND_LABEL: Record<string, string> = { consensus: "Alta confiança", validated: "Qualificado", moderate: "Moderado", ml: "ML" };

/** Strongest pre-game picks of the next hours (one per fixture). */
function HighlightsCard({ items }: { items: PickHighlight[] }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-primary/20 blur-3xl" />
      <div className="flex items-center gap-2"><Flame className="size-5 text-fuchsia-300" aria-hidden="true" /><h2 className="text-[15px] font-bold">Palpites em destaque</h2>
        <span className="ml-auto text-[11px] text-muted-foreground">mais fortes das próximas horas</span></div>
      {items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhum palpite forte nas próximas horas.</p> : (
        <ul className="mt-2 divide-y divide-border/50">
          {items.map((h) => (
            <li key={h.matchId}>
              <Link to="/partidas/$matchId" params={{ matchId: h.matchId }} className="grid grid-cols-[3.2rem_minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm hover:bg-white/[0.02]">
                <span className="text-[11px] tabular-nums text-muted-foreground">{h.when}</span>
                <span className="min-w-0"><b className="truncate">{h.pick}</b> <span className="text-xs text-muted-foreground">vs {h.opponent}</span>
                  {h.tournament && <span className="block truncate text-[10px] text-muted-foreground">{h.tournament}</span>}</span>
                <span className="flex items-center gap-2">
                  <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold ring-1", KIND_STYLE[h.kind] ?? "bg-muted")}>{KIND_LABEL[h.kind] ?? h.kind}</span>
                  {h.percent !== null && <span className="font-mono text-xs font-bold tabular-nums">{h.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Last settled bot picks (official results). */
function RecentResultsCard({ rows }: { rows: { id: string; matchId: string; pickedTeamName: string | null; team1Name: string; team2Name: string; outcome: string; settledAt: string | null; score: string | null }[] }) {
  const done = rows.filter((r) => r.outcome === "won" || r.outcome === "lost").sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? "")).slice(0, 6);
  return (
    <div className="rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur">
      <div className="flex items-center gap-2"><CheckCircle2 className="size-5 text-success" aria-hidden="true" /><h2 className="text-[15px] font-bold">Últimos resultados do bot</h2>
        <Link to="/bot-winrate" className="ml-auto text-xs text-primary hover:underline">ver tudo</Link></div>
      {done.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhum palpite liquidado ainda.</p> : (
        <ul className="mt-2 space-y-1.5 text-sm">
          {done.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              {r.outcome === "won" ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="acertou" /> : <XCircle className="size-4 shrink-0 text-destructive" aria-label="errou" />}
              <span className="min-w-0 flex-1 truncate"><b>{r.pickedTeamName}</b> <span className="text-xs text-muted-foreground">{r.team1Name} {r.score ?? "x"} {r.team2Name}</span></span>
              <span className="shrink-0 text-[10px] text-muted-foreground">{r.settledAt ? formatDateTime(r.settledAt).split(",")[0] : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Right-rail ring: WinRate with wins / losses / voids / pending. */
export function BotWinRateRing({ className }: { className?: string }) {
  const q = useBotLedger();
  const st = q.data?.ready ? q.data.stats : null;
  const r = 54, len = 2 * Math.PI * r;
  const arc = st?.winrate ? len * st.winrate : 0;
  return (
    <section className={cn("rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur md:p-5", className)}>
      <div className="flex items-center gap-2">
        <CalendarDays className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Bot WinRate <span className="font-normal text-muted-foreground">(geral)</span></h2>
        <Link to="/bot-winrate" aria-label="Abrir Bot WinRate" className="ml-auto text-muted-foreground hover:text-foreground">
          <ChevronRight className="size-5" />
        </Link>
      </div>
      {q.isPending ? (
        <Skeleton className="mt-4 h-32" />
      ) : !st ? (
        <p className="mt-4 text-sm text-muted-foreground">Desempenho indisponível agora.</p>
      ) : (
        <div className="mt-3 flex items-center gap-5">
          <div className="relative size-[124px] shrink-0">
            <svg viewBox="0 0 124 124" className="size-full -rotate-90" role="img" aria-label={`WinRate ${fmtPct(st.winrate)}`}>
              <circle cx="62" cy="62" r={r} fill="none" className="stroke-muted" strokeWidth="10" />
              <circle cx="62" cy="62" r={r} fill="none" stroke="var(--primary)" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={`${arc} ${len}`} style={{ filter: "drop-shadow(0 0 6px var(--primary))" }} />
            </svg>
            <span className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-2xl font-extrabold tabular-nums">{fmtPct(st.winrate)}</span>
              <span className="text-xs text-muted-foreground">WinRate</span>
            </span>
          </div>
          <ul className="space-y-2.5 text-sm">
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-success shadow-[0_0_6px_var(--success)]" />{st.won} Vitórias</li>
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-destructive" />{st.lost} Derrotas</li>
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-muted-foreground" />{st.voids} Anulados</li>
            <li className="flex items-center gap-2"><Hourglass className="size-3.5 text-warning" aria-hidden="true" />{st.pending} Pendentes</li>
          </ul>
        </div>
      )}
    </section>
  );
}

/** Active model card: what produces the visible picks today (live data). */
export function ActiveModelCard({ className }: { className?: string }) {
  const fetchMl = useServerFn(getMlLedger);
  const ml = useQuery({ queryKey: ["ml_ledger_v1"], queryFn: () => fetchMl(), staleTime: 60_000, refetchInterval: 300_000 });
  const d = ml.data?.available ? ml.data : null;
  const fam = d?.families.find((f: any) => f.family === d?.display?.family);
  return (
    <section className={cn("rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur md:p-5", className)}>
      <div className="flex items-center gap-2">
        <Layers className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Modelos ativos</h2>
        <Link to="/bot-winrate" aria-label="Ver desempenho" className="ml-auto text-muted-foreground hover:text-foreground"><ChevronRight className="size-5" /></Link>
      </div>
      <div className="mt-3 space-y-2.5 text-sm">
        <div><p className="font-semibold">Elo K=24 <span className="ml-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">Palpite principal</span></p>
          <p className="text-xs text-muted-foreground">+ Elo V6 por tier para Alta confiança e Elite (2 modelos concordando)</p></div>
        <div><p className="flex items-center gap-1.5 font-semibold"><BrainCircuit className="size-4 text-fuchsia-300" aria-hidden="true" />
          {d?.display ? (d.display.family.startsWith("lgbm") ? "LightGBM" : "Logística") + (d.display.family.endsWith("v2") ? " + mapas/elenco" : "") : "ML"}
          <span className="ml-1 rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300">{d?.display?.status === "champion" ? "Campeão" : "Desafiante"}</span></p>
          <p className="text-xs text-muted-foreground">
            {d?.display?.testAccuracy != null ? `Teste: ${(d.display.testAccuracy * 100).toFixed(1)}% · ` : ""}
            {fam && fam.picks > 0 ? `Real: ${fam.won}V ${fam.lost}D (${((fam.winrate ?? 0) * 100).toFixed(0)}%)` : "Real: aguardando jogos"}
            {d ? ` · ${d.pending} previsões pendentes` : ""}</p></div>
        <p className="text-xs text-muted-foreground">Em teste nos jogos reais: V5 · V7 · {d?.activeVersions ?? 0} versões de ML. Troca automática quando um modelo provar vantagem.</p>
      </div>
    </section>
  );
}

/** Top 5 of the official Valve Regional Standings (VRS Global), with a link to the full page. */
export function ValveTopCard({ className }: { className?: string }) {
  const fetchRanking = useServerFn(getValveRanking);
  const q = useQuery({ queryKey: ["valve_ranking_v1"], queryFn: () => fetchRanking(), staleTime: 6 * 60 * 60_000, retry: 1 });
  const teams = q.data?.teams.slice(0, 5) ?? [];
  const local = useQuery(teamsQuery).data ?? [];
  const logoOf = new Map(local.filter((t) => t.logo_url && /^https:\/\//i.test(t.logo_url)).map((t) => [teamKey(t.name), t.logo_url!]));
  const tag = (name: string) => name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?";
  return (
    <section className={cn("rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur md:p-5", className)}>
      <div className="flex items-center gap-2">
        <Trophy className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Rankings Valve (VRS)</h2>
        <Link to="/ranking" aria-label="Abrir rankings" className="ml-auto text-muted-foreground hover:text-foreground">
          <ChevronRight className="size-5" />
        </Link>
      </div>
      {q.isPending ? (
        <Skeleton className="mt-3 h-40" />
      ) : teams.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Ranking indisponível no momento.</p>
      ) : (
        <ol className="mt-2 divide-y divide-border/50">
          {teams.map((t) => (
            <li key={t.position} className="grid grid-cols-[2rem_1.75rem_minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
              <span className={cn("font-semibold tabular-nums", t.position <= 3 && "text-warning")}>#{t.position}</span>
              {logoOf.get(teamKey(t.name)) ? (
                <img src={logoOf.get(teamKey(t.name))} alt="" loading="lazy" className="size-6 object-contain" />
              ) : (
                <span className="flex size-6 items-center justify-center rounded-md bg-primary/15 text-[8px] font-extrabold text-primary-glow ring-1 ring-primary/30">
                  {tag(t.name)}
                </span>
              )}
              <span className="truncate font-medium">{t.name}</span>
              <span className="tabular-nums text-muted-foreground">{t.points.toLocaleString("pt-BR")}</span>
            </li>
          ))}
        </ol>
      )}
      <Link to="/ranking" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
        Ver ranking completo <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
