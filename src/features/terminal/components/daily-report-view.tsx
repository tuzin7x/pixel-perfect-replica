import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getDailyReport } from "@/lib/integrity-monitor.functions";
import { PickPanel } from "./pick-panel";
import type { BotPickRow, BotScore } from "@/lib/engine/fix-bot";
import { LEARNING, type LearnGroup } from "@/lib/engine/bot-learning";
import { TerminalEmpty, friendlyCard } from "./terminal-friendly";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const signed = (x: number) => (x >= 0 ? "+" : "−") + "US$ " + Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const oddTxt = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const roiTxt = (x: number | null) => (x === null ? "—" : (x >= 0 ? "+" : "−") + Math.abs(Math.round(x * 100)) + "%");

/** First day of the bot's picks (fix-bot-v1, owner 2026-11-25): the day list starts here, "ontem" only once it exists. */
const BOT_START = new Date(2026, 10, 25);

type CurvePoint = { at: number; match: string; team: string; profit: number; cum: number };
type BotBlock = { picks: BotPickRow[]; day: BotScore; d7: BotScore; d30: BotScore; curve?: CurvePoint[]; learning?: LearnGroup[] };

/**
 * Resultados (owner 2026-11-25: "esses resultados têm que ser somente do pick que o bot fez"): the bot's picks of the
 * day, each one as its full card (odds line, alert, who entered; GANHOU / PERDEU with the profit and the why once it
 * ends), updating by itself, plus its score and what it learned. Paper picks only.
 */
export function DailyReportView() {
  const today = dayStart(new Date());
  const [offset, setOffset] = useState(0);
  const maxOffset = Math.max(0, Math.round((today.getTime() - dayStart(BOT_START).getTime()) / 86_400_000));
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  const read = useServerFn(getDailyReport);
  const q = useQuery({
    queryKey: ["integrity", "daily-report", day.getTime()],
    queryFn: () => read({ data: { fromMs: day.getTime(), toMs: next.getTime() } }),
    staleTime: offset === 0 ? 20_000 : 30 * 60_000, refetchInterval: offset === 0 ? 30_000 : false, placeholderData: (p) => p,
  });
  const bot = (q.data as { bot?: BotBlock } | undefined)?.bot;
  const title = offset === 0 ? `Hoje · ${ddmm(day)}` : offset === 1 ? `Ontem · ${ddmm(day)}` : `${day.toLocaleDateString("pt-BR", { weekday: "long" })} · ${ddmm(day)}`;
  const dayNav = (
    <nav className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]" aria-label="Escolher o dia">
      <button type="button" disabled={offset >= maxOffset} onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-30" aria-label="Dia anterior"><ChevronLeft className="size-4" /></button>
      {Array.from({ length: Math.min(7, maxOffset + 1) }, (_, i) => Math.min(6, maxOffset) - i).map((o) => {
        const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - o);
        return (
          <button key={o} type="button" aria-pressed={o === offset} onClick={() => setOffset(o)}
            className={"min-h-8 shrink-0 rounded-lg border px-2.5 text-xs font-semibold " + (o === offset ? "border-primary/60 bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
            {o === 0 ? "Hoje" : o === 1 ? "Ontem" : ddmm(d)}
          </button>
        );
      })}
      <button type="button" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-30" aria-label="Próximo dia"><ChevronRight className="size-4" /></button>
    </nav>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {q.isLoading && !bot ? <div className="h-80 animate-pulse rounded-3xl border border-border/60 bg-muted/10" />
        : q.isError ? <p className="text-sm text-red-300">Indisponível agora. Tente de novo em instantes.</p>
        : bot && (
          <>
            <Trajectory bot={bot} />
            <section className="space-y-3" aria-label="Palpites do dia">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-muted-foreground">{title}</h2>
                {dayNav}
              </div>
              {!bot.picks.length
                ? <TerminalEmpty title="Nenhum palpite neste dia">O bot entra quando um jogo chega a Suspeita alta com odd 1,30+.</TerminalEmpty>
                : <div className="space-y-2">{bot.picks.map((p) => <PickPanel key={p.matchId} matchId={p.matchId} />)}</div>}
            </section>
            <Learning groups={bot.learning ?? []} />
          </>
        )}
    </div>
  );
}

/** What the bot learned from its wins and losses (aprendizado-v1). */
function Learning({ groups }: { groups: LearnGroup[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? groups : groups.slice(0, 6);
  return (
    <details className={friendlyCard + " !p-4"}>
      <summary className="cursor-pointer text-sm font-bold">📚 O que o bot aprendeu <span className="font-normal text-muted-foreground">· {groups.filter((g) => g.blocked).length} grupo(s) bloqueado(s)</span></summary>
      <p className="mt-1 text-xs text-muted-foreground">Com {LEARNING.minN}+ resultados, o grupo que perde além do acaso é bloqueado: o bot só observa até melhorar.</p>
      {!groups.length ? <p className="mt-2 text-xs text-muted-foreground">Ainda sem resultados para aprender.</p> : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[460px] text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1 pr-2">Grupo</th><th className="py-1 pr-2">Acertos</th><th className="py-1 pr-2">Mercado dava</th><th className="py-1 pr-2">ROI</th><th className="py-1">Situação</th></tr></thead>
            <tbody className="divide-y divide-border/50">
              {shown.map((g) => (
                <tr key={g.key}>
                  <td className="py-1.5 pr-2 font-semibold">{g.label}</td>
                  <td className="py-1.5 pr-2 font-mono">{g.won}/{g.n} ({Math.round(g.hit * 100)}%)</td>
                  <td className="py-1.5 pr-2 font-mono">{Math.round(g.implied * 100)}%</td>
                  <td className={"py-1.5 pr-2 font-mono font-bold " + (g.roi >= 0 ? "text-emerald-300" : "text-red-300")}>{roiTxt(g.roi)}</td>
                  <td className="py-1.5">{g.blocked ? <span className="rounded-full border border-red-500/60 bg-red-500/10 px-2 py-0.5 font-bold text-red-200">bloqueado</span>
                    : g.n < LEARNING.minN ? <span className="text-muted-foreground">aprendendo ({g.n}/{LEARNING.minN})</span> : <span className="text-emerald-300">liberado</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {groups.length > 6 && <button type="button" onClick={() => setAll((a) => !a)} className="mt-1 text-xs font-semibold text-primary hover:underline">{all ? "Mostrar menos" : `Ver os ${groups.length} grupos`}</button>}
        </div>
      )}
    </details>
  );
}


/**
 * Trajectory of the bot (owner 2026-11-25: "um gráfico maior no topo com a trajetória do bot… um design mais foda e
 * tecnológico, sem repetir palavras"): the running profit of its closed picks as a glowing area chart — today by hour,
 * 7 or 30 days by day, from the bot's first day — with profit, ROI, hits and picks of the range; each pick is a point.
 */
function Trajectory({ bot }: { bot: BotBlock }) {
  const curve = bot.curve ?? [];
  // Opens on "Hoje" only when today already has a settled pick; otherwise on 7 days, never on an empty chart.
  const [range, setRange] = useState<"hoje" | "7" | "30">(() => (curve.some((c) => c.at >= dayStart(new Date()).getTime()) ? "hoje" : "7"));
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const now = Date.now();
  const todayStart = dayStart(new Date()).getTime();
  const botStart = dayStart(BOT_START).getTime();
  const start = range === "hoje" ? todayStart : Math.max(todayStart - (Number(range) - 1) * 86_400_000, botStart);
  const end = todayStart + 86_400_000;
  const sc = range === "hoje" ? bot.day : range === "7" ? bot.d7 : bot.d30;
  const pts = useMemo(() => {
    const before = curve.filter((c) => c.at < start);
    const base = before.length ? before[before.length - 1]!.cum : 0;
    return { base, list: curve.filter((c) => c.at >= start && c.at < end) };
  }, [curve, start, end]);
  const W = 1200, H = 260, L = 8, R = 8, T = 30, B = 34;
  const last = pts.list.length ? pts.list[pts.list.length - 1]!.cum : pts.base;
  // Steps: flat until each pick, then the jump of its result (no fake gradual growth).
  const series = [{ t: start, v: pts.base }, ...pts.list.flatMap((c, i) => [{ t: c.at, v: i ? pts.list[i - 1]!.cum : pts.base }, { t: c.at, v: c.cum }]), { t: Math.min(now, end), v: last }];
  const vals = series.map((p) => p.v).concat(0);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 100) * 0.18;
  const y0 = lo - pad, y1 = hi + pad;
  const x = (t: number) => L + ((t - start) / (end - start)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const total = last - pts.base;
  const up = total >= 0;
  const color = up ? "#34d399" : "#f87171";
  const line = series.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(series[series.length - 1]!.t).toFixed(1)},${H - B} L${x(start).toFixed(1)},${H - B} Z`;
  const dayTicks = Array.from({ length: Math.round((end - start) / 86_400_000) }, (_, i) => start + i * 86_400_000);
  const ticks = range === "hoje"
    ? [0, 4, 8, 12, 16, 20].map((hh) => ({ t: todayStart + hh * 3_600_000, label: `${String(hh).padStart(2, "0")}h` }))
    : dayTicks.filter((_, i) => dayTicks.length <= 8 || i % Math.ceil(dayTicks.length / 7) === 0)
      .map((t) => ({ t: t + 43_200_000, label: t === todayStart ? "hoje" : new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) }));
  const h = hover !== null ? pts.list[hover] : null;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !pts.list.length) return;
    const t = start + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (end - start);
    let best = 0;
    pts.list.forEach((c, i) => { if (Math.abs(c.at - t) < Math.abs(pts.list[best]!.at - t)) best = i; });
    setHover(best);
  };
  const stats: [string, string][] = [["ROI", roiTxt(sc.roi)], ["Acertos", sc.settled ? `${sc.won}/${sc.settled}` : "—"], ["Palpites", String(sc.picks)], ["Em jogo", String(sc.picks - sc.settled)]];
  return (
    <section className="relative overflow-hidden rounded-3xl border border-border/70 bg-card/90 bg-[radial-gradient(120%_80%_at_100%_0%,rgba(124,58,237,0.2),transparent_60%)]" aria-label="Trajetória do bot">
      <div className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:linear-gradient(to_right,currentColor_1px,transparent_1px),linear-gradient(to_bottom,currentColor_1px,transparent_1px)] [background-size:48px_48px]" aria-hidden="true" />
      <div className="relative flex flex-wrap items-start gap-4 px-5 pt-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
            <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden="true" />Trajetória · bot 7x
          </p>
          <p className={"mt-1 font-mono text-4xl font-black tabular-nums tracking-tight sm:text-5xl " + (up ? "text-emerald-300" : "text-red-300")} style={{ textShadow: `0 0 28px ${color}55` }}>{signed(total)}</p>
        </div>
        <div className="ml-auto flex rounded-xl border border-border/70 bg-background/40 p-0.5" role="group" aria-label="Período">
          {([["hoje", "Hoje"], ["7", "7 dias"], ["30", "30 dias"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={range === k} onClick={() => { setRange(k); setHover(null); }}
              className={"min-h-8 rounded-lg px-3 text-xs font-bold " + (range === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>
          ))}
        </div>
      </div>
      <dl className="relative mt-3 grid grid-cols-4 gap-px border-y border-border/60 bg-border/60">
        {stats.map(([k, v]) => (
          <div key={k} className="bg-card px-4 py-2">
            <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{k}</dt>
            <dd className="font-mono text-lg font-black tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="relative px-2 pb-2">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Lucro do bot no período: ${signed(total)}`}>
          <defs>
            <linearGradient id="traj-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient>
            <filter id="traj-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-muted-foreground/40" strokeDasharray="6 6" />
          <text x={W - R - 4} y={y(0) - 6} textAnchor="end" className="fill-muted-foreground text-[13px]">0</text>
          <path d={area} fill="url(#traj-area)" />
          <path d={line} fill="none" stroke={color} strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" filter="url(#traj-glow)" />
          {x(now) < W - R && <line x1={x(now)} x2={x(now)} y1={T - 10} y2={H - B} stroke="currentColor" className="text-primary/50" strokeDasharray="3 4" />}
          {pts.list.map((c, i) => (
            <g key={c.at + c.match}>
              <circle cx={x(c.at)} cy={y(c.cum)} r={hover === i ? 13 : 9} fill={c.profit >= 0 ? "#34d399" : "#f87171"} opacity={0.2} />
              <circle cx={x(c.at)} cy={y(c.cum)} r={hover === i ? 6.5 : 5} fill={c.profit >= 0 ? "#34d399" : "#f87171"} stroke="#0b0b12" strokeWidth={2} />
            </g>
          ))}
          {ticks.map((tk) => <text key={tk.t} x={x(tk.t)} y={H - 10} textAnchor="middle" className="fill-muted-foreground text-[13px]">{tk.label}</text>)}
        </svg>
        {h && (
          <div className="pointer-events-none absolute top-2 rounded-xl border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur" style={{ left: `${Math.min(78, Math.max(2, (x(h.at) / W) * 100 - 10))}%` }}>
            <p className="font-bold">{h.match}</p>
            <p>{h.team} · <span className={h.profit >= 0 ? "text-emerald-300" : "text-red-300"}>{signed(h.profit)}</span></p>
            <p className="text-muted-foreground">{new Date(h.at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} {hhmm(h.at)} · acumulado {signed(h.cum)}</p>
          </div>
        )}
        {!pts.list.length && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Nenhum palpite encerrado neste período.</p>}
      </div>
    </section>
  );
}
