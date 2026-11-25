import { useState } from "react";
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

type BotBlock = { picks: BotPickRow[]; day: BotScore; d7: BotScore; d30: BotScore; learning?: LearnGroup[] };

/**
 * Resultados (owner 2026-11-25: "esses resultados têm que ser somente do pick que o bot fez"): the bot's picks of the
 * day, each one as its full card (odds line, alert, who entered; GANHOU / PERDEU with the profit and the why once it
 * ends), updating by itself, plus its score and what it learned. Paper picks only.
 */
export function DailyReportView() {
  const today = dayStart(new Date());
  const [offset, setOffset] = useState(0);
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
          <button type="button" onClick={() => setOffset((o) => o + 1)} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted" aria-label="Dia anterior"><ChevronLeft className="size-4" /></button>
          {Array.from({ length: 7 }, (_, i) => 6 - i).map((o) => {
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
