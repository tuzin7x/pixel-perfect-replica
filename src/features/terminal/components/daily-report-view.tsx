import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, ChevronLeft, ChevronRight, FileBarChart2 } from "lucide-react";
import { getDailyReport } from "@/lib/integrity-monitor.functions";
import { PickPanel } from "./pick-panel";
import type { BotPickRow, BotScore } from "@/lib/engine/fix-bot";
import { LEARNING, type LearnGroup } from "@/lib/engine/bot-learning";
import { TerminalPageIntro, TerminalEmpty, friendlyCard } from "./terminal-friendly";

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
  const title = offset === 0 ? `Palpites de hoje · ${ddmm(day)}` : offset === 1 ? `Palpites de ontem · ${ddmm(day)}` : `Palpites de ${day.toLocaleDateString("pt-BR", { weekday: "long" })} · ${ddmm(day)}`;
  return (
    <div className="space-y-4">
      <TerminalPageIntro eyebrow="Resultados · palpites do bot" title={title} icon={FileBarChart2} description="Cada entrada do bot, o porquê e o resultado.">
        <nav className="-mx-1 mt-3 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" aria-label="Escolher o dia">
          <button type="button" disabled={offset >= maxOffset} onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40" aria-label="Dia anterior"><ChevronLeft className="size-4" /></button>
          {Array.from({ length: Math.min(7, maxOffset + 1) }, (_, i) => Math.min(6, maxOffset) - i).map((o) => {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - o);
            return (
              <button key={o} type="button" aria-pressed={o === offset} onClick={() => setOffset(o)}
                className={"min-h-9 shrink-0 rounded-lg border px-2.5 text-xs font-semibold " + (o === offset ? "border-primary/60 bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                {o === 0 ? "Hoje" : o === 1 ? "Ontem" : ddmm(d)}
              </button>
            );
          })}
          <button type="button" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40" aria-label="Próximo dia"><ChevronRight className="size-4" /></button>
          {offset > 6 && <span className="ml-1 inline-flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="size-3.5" />{day.toLocaleDateString("pt-BR")}</span>}
        </nav>
      </TerminalPageIntro>

      {q.isLoading && !bot ? <p className="text-sm text-muted-foreground">Carregando…</p>
        : q.isError ? <p className="text-sm text-red-300">Indisponível agora. Tente de novo em instantes.</p>
        : bot && (
          <>
            <Trajectory curve={bot.curve ?? []} />
            <Score bot={bot} />
            {!bot.picks.length
              ? <TerminalEmpty title="Nenhum palpite do bot neste dia">O bot entra quando um jogo chega a Suspeita alta com odd 1,30+.</TerminalEmpty>
              : <div className="space-y-5">{bot.picks.map((p) => <PickPanel key={p.matchId} matchId={p.matchId} />)}</div>}
            <Learning groups={bot.learning ?? []} />
          </>
        )}
    </div>
  );
}

/** Score of the bot: today, 7 and 30 days. */
function Score({ bot }: { bot: BotBlock }) {
  const cards: [string, BotScore][] = [["Hoje", bot.day], ["7 dias", bot.d7], ["30 dias", bot.d30]];
  return (
    <section className="grid grid-cols-3 gap-2" aria-label="Placar do bot">
      {cards.map(([label, sc]) => (
        <div key={label} className="min-w-0 rounded-2xl border border-border/75 bg-card/90 p-2.5 sm:p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className={"mt-0.5 truncate font-mono text-base font-black tabular-nums sm:text-2xl " + (sc.profit > 0 ? "text-emerald-300" : sc.profit < 0 ? "text-red-300" : "")}>{sc.settled ? signed(sc.profit) : "—"}</p>
          <p className="text-[11px] text-muted-foreground sm:text-xs">
            {sc.picks ? <>ROI <b className="text-foreground">{roiTxt(sc.roi)}</b> · {sc.won}/{sc.settled}{sc.picks > sc.settled ? ` · ${sc.picks - sc.settled} aberto` : ""}</> : "sem palpite"}
          </p>
        </div>
      ))}
    </section>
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
 * Trajectory of the bot (owner 2026-11-25: "um gráfico maior no topo com a trajetória do bot, contando com o dia de
 * hoje; quanto mais o dia vai passando vai trocando a data"): running profit of its settled picks, day by day up to
 * today, with each pick as a point (hover for the match and the result).
 */
function Trajectory({ curve }: { curve: CurvePoint[] }) {
  const [days, setDays] = useState<7 | 30>(30);
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const today = dayStart(new Date()).getTime() + 86_400_000;
  // Starts on the bot's first day (owner 2026-11-25), not a month of nothing before it.
  const start = Math.max(today - days * 86_400_000, dayStart(BOT_START).getTime());
  const pts = useMemo(() => {
    const before = curve.filter((c) => c.at < start);
    const base = before.length ? before[before.length - 1]!.cum : 0;
    return { base, list: curve.filter((c) => c.at >= start) };
  }, [curve, start]);
  const W = 1200, H = 260, L = 70, R = 16, T = 18, B = 30;
  const vals = [pts.base, ...pts.list.map((c) => c.cum), 0];
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 100) * 0.12;
  const y0 = lo - pad, y1 = hi + pad;
  const x = (t: number) => L + ((t - start) / (today - start)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const steps = [`M${x(start).toFixed(1)},${y(pts.base).toFixed(1)}`];
  let prev = pts.base;
  for (const c of pts.list) { steps.push(`L${x(c.at).toFixed(1)},${y(prev).toFixed(1)}`, `L${x(c.at).toFixed(1)},${y(c.cum).toFixed(1)}`); prev = c.cum; }
  steps.push(`L${x(Date.now()).toFixed(1)},${y(prev).toFixed(1)}`);
  const total = prev;
  const nDays = Math.round((today - start) / 86_400_000);
  const ticks = Array.from({ length: Math.min(nDays, 7) }, (_, i) => start + (i + 0.5) * ((today - start) / Math.min(nDays, 7)));
  const h = hover !== null ? pts.list[hover] : null;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !pts.list.length) return;
    const t = start + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (today - start);
    let best = 0;
    pts.list.forEach((c, i) => { if (Math.abs(c.at - t) < Math.abs(pts.list[best]!.at - t)) best = i; });
    setHover(best);
  };
  return (
    <section className={friendlyCard + " !p-4"} aria-label="Trajetória do bot">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-black">Trajetória do bot</h2>
        <span className={"font-mono text-lg font-black " + (total >= 0 ? "text-emerald-300" : "text-red-300")}>{signed(total)}</span>
        <span className="text-xs text-muted-foreground">lucro acumulado · {pts.list.length} palpite(s) encerrado(s)</span>
        <div className="ml-auto flex gap-1" role="group" aria-label="Período">
          {([7, 30] as const).map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => { setDays(n); setHover(null); }}
              className={"min-h-8 rounded-full border px-3 text-xs font-semibold " + (days === n ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{n} dias</button>
          ))}
        </div>
      </div>
      <div className="relative mt-2">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Lucro acumulado do bot: ${signed(total)}`}>
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="stroke-muted-foreground/50" />
          <text x={L - 8} y={y(0) + 4} textAnchor="end" className="fill-muted-foreground text-[12px]">0</text>
          {hi > 0 && <text x={L - 8} y={y(hi) + 4} textAnchor="end" className="fill-emerald-300 text-[12px]">{signed(hi).replace(",00", "")}</text>}
          {lo < 0 && <text x={L - 8} y={y(lo) + 4} textAnchor="end" className="fill-red-300 text-[12px]">{signed(lo).replace(",00", "")}</text>}
          {ticks.map((t) => (
            <text key={t} x={x(t)} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[12px]">
              {Math.abs(t - (today - 86_400_000 / 2)) < 86_400_000 / 2 ? "hoje" : new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
            </text>
          ))}
          <line x1={x(today - 86_400_000)} x2={x(today - 86_400_000)} y1={T} y2={H - B} className="stroke-primary/40" strokeDasharray="4 4" />
          <path d={steps.join(" ")} fill="none" strokeWidth={3} className={total >= 0 ? "stroke-emerald-400" : "stroke-red-400"} strokeLinejoin="round" />
          {pts.list.map((c, i) => <circle key={c.at + c.match} cx={x(c.at)} cy={y(c.cum)} r={hover === i ? 7 : 5} className={c.profit >= 0 ? "fill-emerald-400" : "fill-red-400"} />)}
        </svg>
        {h && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-border bg-popover/95 px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: `${Math.min(80, Math.max(2, (x(h.at) / W) * 100 - 10))}%` }}>
            <p className="font-bold">{h.match}</p>
            <p>{h.team} · <span className={h.profit >= 0 ? "text-emerald-300" : "text-red-300"}>{signed(h.profit)}</span></p>
            <p className="text-muted-foreground">{new Date(h.at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} {hhmm(h.at)} · total {signed(h.cum)}</p>
          </div>
        )}
        {!pts.list.length && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">A linha começa quando o primeiro palpite do bot terminar.</p>}
      </div>
    </section>
  );
}
