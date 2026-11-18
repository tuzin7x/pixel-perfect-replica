import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, CheckCircle2, Flame, XCircle, CalendarDays, ChevronRight, Crosshair, Hourglass, Layers, Swords, Trophy, Zap } from "lucide-react";
import { getValveRanking } from "@/lib/valve-ranking.functions";
import { teamsQuery } from "@/lib/queries";
import { teamKey } from "@/lib/team-key";
import { getPregameOpinionHistory } from "@/lib/pregame-opinions.functions";
import { getMlLedger } from "@/lib/ml-ledger.functions";
import { wilson } from "@/lib/engine/calibration";
import { formatDateTime } from "@/lib/format";
import { useProfileCard } from "@/lib/use-social";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Monogram } from "@/components/brand";
import { ValueBadge, VALUE_SLOT_CLASS } from "@/components/match-row";
import { QueryErrorNotice } from "@/components/query-error";
import type { PickOddsView } from "@/lib/board-view";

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
/** `odd`: fresh tradeable decimal odd of the picked side; `value`: the SAME value reading as the
 * card and the match page (board-view `pickValueView`). Display only; never chooses the pick. */
export type PickHighlight = { matchId: string; when: string; pick: string; opponent: string; percent: number | null; kind: string; tournament: string | null;
  odd?: number | null; value?: PickOddsView | null };

export function PainelOverview({ liveCount, upcomingCount, highlights = [], highlightsState = "ready" }: { liveCount: number; upcomingCount: number; highlights?: PickHighlight[]; highlightsState?: HighlightsState }) {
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
      {q.isPending ? (
        <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"><Skeleton className="h-[230px] rounded-2xl" /><Skeleton className="h-[230px] rounded-2xl" /></div>
      ) : q.isError ? (
        <QueryErrorNotice className="mt-4" what="o WinRate do 7x" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : (
        <HeroStats st={st} bo3={bo3} hc={hc} el={el} series={(q.data?.ready ? q.data.series : []) as any[]} rows={(q.data?.ready ? q.data.rows : []) as any[]} liveCount={liveCount} upcomingCount={upcomingCount} />
      )}
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* On phones the same card is shown at the top of the Painel instead. */}
        <div className="hidden md:block"><HighlightsCard items={highlights} state={highlightsState} /></div>
        <RecentResultsCard rows={(q.data?.ready ? q.data.rows : []) as any[]} state={q.isPending ? "loading" : q.isError ? "error" : "ready"} />
      </div>
    </section>
  );
}

/** Strongest pre-game picks. Preserve left-aligned matchup; only center the qualified badge in its column. */
/** "loading"/"error" never read as "no strong pick" (designer review round 7). */
export type HighlightsState = "loading" | "error" | "ready";

export function HighlightsCard({ items, state = "ready" }: { items: PickHighlight[]; state?: HighlightsState }) {
  return (
    <div className="relative @container overflow-hidden rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-primary/20 blur-3xl" />
      <div className="relative flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Flame className="size-5 shrink-0 text-[#39FF88]" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Palpites em destaque</h2>
        <span className="ml-auto text-right text-[11px] text-muted-foreground">mais fortes das próximas horas</span>
      </div>
      {items.length === 0 ? (
        <p className="relative mt-3 text-sm text-muted-foreground" role={state === "ready" ? undefined : "status"}>
          {state === "loading" ? "Carregando palpites…"
            : state === "error" ? "Palpites indisponíveis nesta consulta; não significa que não haja palpite forte."
              : "Nenhum palpite forte nas próximas horas."}</p>
      ) : (
        <ul className="relative mt-3 divide-y divide-border/50">
          {items.map((h) => (
            <li key={h.matchId}>
              <Link
                to="/partidas/$matchId"
                params={{ matchId: h.matchId }}
                className="grid min-w-0 grid-cols-[3.75rem_minmax(0,1fr)_3.5rem] items-center gap-2 rounded-md py-2.5 @md:grid-cols-[4.2rem_minmax(0,1fr)_6.25rem_3.5rem] text-sm transition-colors hover:bg-[#39FF88]/[0.04]"
              >
                <span className="text-left text-[11px] tabular-nums text-muted-foreground">{h.when}</span>
                <span className="min-w-0 text-left">
                  <span className="block min-w-0 truncate" title={h.pick + " vs " + h.opponent}>
                    <strong className="font-semibold">{h.pick}</strong>
                    <span className="text-xs text-muted-foreground"> vs {h.opponent}</span>
                  </span>
                  {h.tournament && <span className="block min-w-0 truncate text-[10px] text-muted-foreground" title={h.tournament}>{h.tournament}</span>}
                </span>
                {/* Phones: every highlight is qualified, so the badge column gives its width to the
                    team name, which was cut to 5 letters at 360 px (designer v1). */}
                <span data-highlight-pick="qualified" className="hidden min-w-0 items-center justify-center @md:flex">
                  <span className="shrink-0 whitespace-nowrap rounded border border-[#39FF88]/35 bg-[#39FF88]/[0.09] px-1.5 py-0.5 text-[10px] font-bold text-[#74FFB0]">Qualificado</span>
                </span>
                <span className="flex w-full flex-col items-end text-right font-mono text-xs font-bold tabular-nums">
                  <span title={h.percent === null ? "Sem probabilidade registrada" : undefined}>
                    {h.percent === null ? "—" : h.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"}
                  </span>
                  <HighlightOdd odd={h.value?.odd ?? h.odd ?? null} />
                </span>
                {/* The value line always keeps its height, with or without a quote: the odds
                    arrive after the first paint and used to push the page down (CLS 0,16). */}
                {h.value ? <ValueBadge v={h.value} compact className="col-span-full mt-0 justify-end" />
                  : <span aria-hidden="true" data-value-slot="" className={"col-span-full block " + VALUE_SLOT_CLASS} />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Odd of the picked side under the % (or "sem odd"). The value reading (EV gross/net, guards,
 * liquidity, line) is the shared `ValueBadge` below the row, never recomputed here. */
function HighlightOdd({ odd }: { odd: number | null }) {
  if (odd === null || !(odd > 1)) return <span className="text-[10px] font-medium text-muted-foreground" title="Palpite gravado antes de 11/11 sem odd da Polymarket: não entra no WinRate nem no lucro">sem odd</span>;
  return (
    <span className="text-[10px] font-medium text-muted-foreground" title="Odd da Polymarket para este palpite">
      @{odd.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
}

/** Last settled bot picks (official results). */
function RecentResultsCard({ rows, state = "ready" }: { rows: { id: string; matchId: string; pickedTeamName: string | null; team1Name: string; team2Name: string; outcome: string; settledAt: string | null; score: string | null }[]; state?: HighlightsState }) {
  const done = rows.filter((r) => r.outcome === "won" || r.outcome === "lost").sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? "")).slice(0, 6);
  return (
    <div className="rounded-xl border border-border/70 bg-card/85 p-4 backdrop-blur">
      <div className="flex items-center gap-2"><CheckCircle2 className="size-5 text-success" aria-hidden="true" /><h2 className="text-[15px] font-bold">Últimos resultados do bot</h2>
        <Link to="/bot-winrate" className="ml-auto inline-flex min-h-11 items-center px-1 text-xs text-primary hover:underline sm:min-h-0">ver tudo</Link></div>
      {done.length === 0 ? <p className="mt-3 text-sm text-muted-foreground" role={state === "ready" ? undefined : "status"}>
        {state === "loading" ? "Carregando resultados…" : state === "error" ? "Resultados indisponíveis agora (erro ao carregar); não significa que não haja resultado." : "Nenhum palpite liquidado ainda."}</p> : (
        <ul className="mt-2 space-y-2 text-sm">
          {/* Designer 2026-11-18: the pick and the full score each get their own line, so the score and the
              opponent are no longer cut off ("UNiTY esports 1 : 2..."). */}
          {done.map((r) => (
            <li key={r.id} className="flex items-start gap-2" data-result-row>
              {r.outcome === "won" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="acertou" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="errou" />}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <b className="min-w-0 truncate">{r.pickedTeamName}</b>
                  <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{r.settledAt ? formatDateTime(r.settledAt).split(",")[0] : ""}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground" title={`${r.team1Name} ${r.score ?? "x"} ${r.team2Name}`}>
                  {r.team1Name} <b className="font-mono font-semibold text-foreground/90">{r.score ?? "x"}</b> {r.team2Name}
                </span>
              </span>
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
        <Link to="/bot-winrate" aria-label="Abrir Bot WinRate" className="-my-2 -mr-2 ml-auto inline-flex size-11 items-center justify-center text-muted-foreground hover:text-foreground sm:m-0 sm:size-auto">
          <ChevronRight className="size-5" />
        </Link>
      </div>
      {q.isPending ? (
        <Skeleton className="mt-4 h-32" />
      ) : q.isError ? (
        <QueryErrorNotice className="mt-4" what="o WinRate" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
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
        <Link to="/bot-winrate" aria-label="Ver desempenho" className="-my-2 -mr-2 ml-auto inline-flex size-11 items-center justify-center text-muted-foreground hover:text-foreground sm:m-0 sm:size-auto"><ChevronRight className="size-5" /></Link>
      </div>
      {ml.isError && <QueryErrorNotice className="mt-3" what="o resultado dos modelos de ML" error={ml.error} onRetry={() => void ml.refetch()} retrying={ml.isFetching} />}
      <div className="mt-3 space-y-2.5 text-sm">
        <div><p className="font-semibold">Elo K=24 <span className="ml-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">Palpite principal</span></p>
          <p className="text-xs text-muted-foreground">+ Elo V6 por tier para Alta confiança e Elite (2 modelos concordando)</p></div>
        <div><p className="flex items-center gap-1.5 font-semibold"><BrainCircuit className="size-4 text-fuchsia-300" aria-hidden="true" />
          {d?.display ? (d.display.family.startsWith("lgbm") ? "LightGBM" : "Logística") + (d.display.family.endsWith("v2") ? " + mapas/elenco" : "") : "ML"}
          <span className="ml-1 rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300">{d?.display?.status === "champion" ? "Campeão" : "Desafiante"}</span></p>
          <p className="text-xs text-muted-foreground">
            {d?.display?.testAccuracy != null ? `Teste: ${(d.display.testAccuracy * 100).toFixed(1).replace(".", ",")}% · ` : ""}
            {fam && fam.picks > 0 ? `Real: ${fam.won}V ${fam.lost}D (${((fam.winrate ?? 0) * 100).toFixed(0)}%)` : ml.isError ? "Real: indisponível" : ml.isPending ? "Real: carregando…" : "Real: aguardando jogos"}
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
        <Link to="/ranking" aria-label="Abrir rankings" className="-my-2 -mr-2 ml-auto inline-flex size-11 items-center justify-center text-muted-foreground hover:text-foreground sm:m-0 sm:size-auto">
          <ChevronRight className="size-5" />
        </Link>
      </div>
      {q.isPending ? (
        <Skeleton className="mt-3 h-40" />
      ) : q.isError ? (
        <QueryErrorNotice className="mt-3" what="o ranking da Valve" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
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
      <Link to="/ranking" className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline sm:min-h-0">
        Ver ranking completo <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}

/** Neon HUD: big real WinRate with radar art and the real evolution line,
 * plus three glowing tiles (pending picks, total picks, agenda). One WinRate: every pick counts. */
function HeroStats({ st, bo3, series, rows, liveCount, upcomingCount }: {
  st: any; bo3: any; hc: any; el: any; series: { n: number; winrate: number }[]; rows: { id: string; outcome: string; settledAt: string | null }[]; liveCount: number; upcomingCount: number;
}) {
  const last10 = rows.filter((r) => r.outcome === "won" || r.outcome === "lost")
    .sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? "")).slice(0, 10).reverse();
  const hits10 = last10.filter((r) => r.outcome === "won").length;
  const bo3n = bo3 ? bo3.won + bo3.lost : 0;
  const pts = series.slice(-40);
  const W = 260, H = 84;
  const xs = (i: number) => (pts.length < 2 ? 0 : (i / (pts.length - 1)) * W);
  const ys = (v: number) => H - ((v - 0.3) / 0.6) * H;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${Math.max(0, Math.min(H, ys(p.winrate))).toFixed(1)}`).join(" ");
  const wr = st?.winrate ?? null;
  const ci = st ? wilson(st.won ?? 0, (st.won ?? 0) + (st.lost ?? 0)) : null;
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      {/* main HUD */}
      <div className="rounded-2xl bg-gradient-to-br from-primary/70 via-fuchsia-500/40 to-cyan-400/50 p-px shadow-[0_0_40px_-12px_var(--primary)]">
        <div className="relative h-full overflow-hidden rounded-2xl bg-[#0b0814]/95 p-5">
          <svg aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-[340px] opacity-60" viewBox="0 0 200 200">
            <defs><radialGradient id="hudg" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="rgba(168,85,247,0.35)" /><stop offset="100%" stopColor="transparent" /></radialGradient></defs>
            <circle cx="100" cy="100" r="98" fill="url(#hudg)" />
            {[30, 55, 80, 98].map((r) => <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="rgba(192,132,252,0.22)" strokeDasharray={r === 98 ? "2 4" : undefined} />)}
            <line x1="100" y1="0" x2="100" y2="200" stroke="rgba(192,132,252,0.18)" /><line x1="0" y1="100" x2="200" y2="100" stroke="rgba(192,132,252,0.18)" />
          </svg>
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-[340px] animate-[spin_7s_linear_infinite] rounded-full opacity-40"
            style={{ background: "conic-gradient(from 0deg, transparent 0deg, rgba(232,121,249,0.45) 40deg, transparent 70deg)", maskImage: "radial-gradient(circle, black 60%, transparent 70%)" }} />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.6) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.6) 1px,transparent 1px)", backgroundSize: "28px 28px" }} />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-fuchsia-300"><Monogram className="size-5 drop-shadow-[0_0_6px_#8b5cf6]" /> WinRate real do 7x Bot</p>
              <p className="mt-1 bg-gradient-to-r from-white via-fuchsia-200 to-cyan-200 bg-clip-text font-display text-6xl font-black tabular-nums text-transparent drop-shadow-[0_0_24px_rgba(232,121,249,0.35)] md:text-7xl">{fmtPct(wr)}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-success/15 px-2.5 py-1 font-bold text-success ring-1 ring-success/40">{st?.won ?? 0} vitórias</span>
                <span className="rounded-full bg-destructive/15 px-2.5 py-1 font-bold text-destructive ring-1 ring-destructive/40">{st?.lost ?? 0} derrotas</span>
                {bo3 && bo3.won + bo3.lost > 0 && <span className="rounded-full bg-primary/15 px-2.5 py-1 font-bold text-primary-glow ring-1 ring-primary/40">BO3 {fmtPct(bo3.won / (bo3.won + bo3.lost))}</span>}
                <span className="rounded-full bg-white/5 px-2.5 py-1 text-muted-foreground ring-1 ring-white/10" title="Todos os palpites oficiais registrados antes do jogo">{st?.resolved ?? 0} resolvidos · {st?.pending ?? 0} pendentes{st?.voids ? ` · ${st.voids} anulados` : ""}</span>
              </div>
              {ci && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  IC95 {fmtPct(ci.lo)}–{fmtPct(ci.hi)}
                  {/* The bot-vs-market comparison lives in the banner above (one place on the first screen). */}
                </p>
              )}
            </div>
            {pts.length >= 2 && (
              <div className="min-w-[220px] flex-1 md:max-w-[300px]">
                <svg viewBox={`0 0 ${W} ${H}`} className="h-[84px] w-full overflow-visible" role="img" aria-label="Evolução do WinRate real">
                  <defs><linearGradient id="hudArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="rgba(232,121,249,0.45)" /><stop offset="100%" stopColor="transparent" /></linearGradient></defs>
                  {/* 50%: the market expectation covers only the picks with odds, not this whole curve (designer review). */}
                  <line x1="0" x2={W} y1={ys(0.5)} y2={ys(0.5)} stroke="rgba(255,255,255,0.15)" strokeDasharray="3 4" />
                  <path d={`${line} L${W},${H} L0,${H} Z`} fill="url(#hudArea)" />
                  <path d={line} fill="none" stroke="#e879f9" strokeWidth="2.2" style={{ filter: "drop-shadow(0 0 6px #e879f9)" }} />
                  <circle cx={xs(pts.length - 1)} cy={ys(pts[pts.length - 1]!.winrate)} r="3.5" fill="#fff" style={{ filter: "drop-shadow(0 0 6px #e879f9)" }} />
                </svg>
                <p className="mt-1 text-right text-[10px] text-muted-foreground">evolução real · linha tracejada = 50%</p>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* side tiles */}
      <div className="grid gap-3">
        <LastTenTile items={last10} hits={hits10} />
        <RingTile label="Acerto em BO3" value={bo3n ? bo3.won / bo3n : null} sub={bo3n ? `${bo3.won}V · ${bo3.lost}D · formato com mais palpites` : "aguardando resultados"} />
        <GlowTile icon={CalendarDays} grad="from-pink-500/70 to-rose-500/30" tone="text-pink-300" label="Agenda"
          value={String(upcomingCount)} sub={liveCount ? "" : "nenhuma ao vivo agora"} live={liveCount} />
      </div>
    </div>
  );
}

/** Real last-10 results as dots that pop in one by one (oldest -> newest). */
function LastTenTile({ items, hits }: { items: { id: string; outcome: string }[]; hits: number }) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-emerald-400/60 to-green-700/20 p-px">
      <div className="relative h-full overflow-hidden rounded-2xl bg-[#0b0814]/95 px-4 py-3.5">
        <div aria-hidden="true" className="kpi-scan pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-emerald-300/10 to-transparent" />
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Últimos {items.length || 10} palpites</p>
        <div className="mt-2 flex items-center gap-1.5" aria-label={`${hits} acertos nos últimos ${items.length} palpites`}>
          {items.length === 0 && <span className="text-sm text-muted-foreground">aguardando resultados</span>}
          {items.map((r, i) => (
            <span key={r.id} className={cn("kpi-dot size-3.5 rounded-full", r.outcome === "won" ? "bg-success shadow-[0_0_8px_var(--success)]" : "bg-destructive/80")}
              style={{ animationDelay: `${i * 90}ms` }} title={r.outcome === "won" ? "Acerto" : "Erro"} />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground"><b className="font-display text-xl text-emerald-300">{hits}</b> / {items.length || 10} acertos · resultado oficial</p>
      </div>
    </div>
  );
}

/** Animated ring gauge for a real WinRate. */
function RingTile({ label, value, sub }: { label: string; value: number | null; sub: string }) {
  const r = 26, c = 2 * Math.PI * r, off = c * (1 - (value ?? 0));
  return (
    <div className="rounded-2xl bg-gradient-to-br from-fuchsia-500/60 to-purple-700/20 p-px">
      <div className="relative flex h-full items-center gap-4 overflow-hidden rounded-2xl bg-[#0b0814]/95 px-4 py-3.5">
        <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" aria-hidden="true">
          <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
          <circle cx="32" cy="32" r={r} fill="none" stroke="url(#ringg)" strokeWidth="6" strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={off} className="kpi-ring" style={{ ["--from" as string]: String(c), filter: "drop-shadow(0 0 5px #e879f9)" }} />
          <defs><linearGradient id="ringg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0abfc" /><stop offset="1" stopColor="#a855f7" /></linearGradient></defs>
        </svg>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
          <p className="font-display text-3xl font-black tabular-nums text-fuchsia-200">{value === null ? "—" : fmtPct(value)}</p>
          <p className="truncate text-[11px] text-muted-foreground">{sub}</p>
        </div>
      </div>
    </div>
  );
}

function GlowTile({ icon: Icon, grad, tone, label, value, sub, live }: { icon: typeof Zap; grad: string; tone: string; label: string; value: string; sub: string; live?: number }) {
  return (
    <div className={cn("rounded-xl bg-gradient-to-r p-px", grad)}>
      <div className="relative flex h-full items-center gap-3 overflow-hidden rounded-xl bg-[#0b0814]/95 px-4 py-3">
        <div aria-hidden="true" className={cn("pointer-events-none absolute -left-6 top-1/2 size-20 -translate-y-1/2 rounded-full bg-gradient-to-r opacity-30 blur-2xl", grad)} />
        <span className={cn("relative flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10", tone)}><Icon className="size-5 drop-shadow-[0_0_6px_currentColor]" aria-hidden="true" /></span>
        <span className="relative min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
          <span className={cn("block font-display text-2xl font-black tabular-nums", tone)}>{value}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {live ? <span className="inline-flex items-center gap-1.5 font-semibold text-success"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-success" /></span>{live} ao vivo agora</span> : sub}
          </span>
        </span>
      </div>
    </div>
  );
}
