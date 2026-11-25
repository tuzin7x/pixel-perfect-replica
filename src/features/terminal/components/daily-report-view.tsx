import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Crown, FileBarChart2, ShieldAlert, Sparkles, Target, UserPlus, XCircle } from "lucide-react";
import { getDailyReport, getMatchPhases } from "@/lib/integrity-monitor.functions";
import { botProfit, type BotPickRow, type BotScore } from "@/lib/engine/fix-bot";
import { FIX_LEVEL_LABEL, type FixLevel } from "@/lib/engine/fix-score";
import type { DailyMatchRow, DailyReport } from "@/lib/engine/daily-report";
import { TerminalPageIntro, TerminalEmpty, friendlyCard } from "./terminal-friendly";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const signed = (x: number) => (x >= 0 ? "+" : "−") + "US$ " + Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TIER: Record<string, string> = { s: "Tier S", a: "Tier 1", b: "Tier 2", c: "Tier 3", d: "Tier 4" };
const LEVEL_TONE: Record<FixLevel, string> = {
  normal: "border-border text-muted-foreground", atencao: "border-amber-500/50 text-amber-300",
  suspeita: "border-orange-500/60 text-orange-300", alta: "border-red-500/70 bg-red-500/15 text-red-200",
};
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/**
 * "Resultados do dia" (owner 2026-11-25): one page per day with every finished match, what the money did before the
 * result, who was behind it and whether it was right. Display only; never a pick.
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
    staleTime: offset === 0 ? 60_000 : 30 * 60_000, refetchInterval: offset === 0 ? 120_000 : false, placeholderData: (p) => p,
  });
  const r = q.data as (DailyReport & { fromMs: number; bot?: BotBlock }) | undefined;
  const [order, setOrder] = useState<"suspeita" | "horario">("suspeita");
  const ranked = useMemo(() => !r ? [] : order === "horario" ? r.rows
    : [...r.rows].sort((a, b) => (b.pre?.score ?? -1) - (a.pre?.score ?? -1) || (b.peak?.score ?? -1) - (a.peak?.score ?? -1)), [r, order]);
  const botBy = useMemo(() => new Map((r?.bot?.picks ?? []).map((p) => [p.matchId, p])), [r]);
  const title = offset === 0 ? `Resultados de hoje · ${ddmm(day)}` : offset === 1 ? `Resultados de ontem · ${ddmm(day)}` : `Resultados de ${day.toLocaleDateString("pt-BR", { weekday: "long" })} · ${ddmm(day)}`;
  return (
    <div className="space-y-4">
      <TerminalPageIntro eyebrow="Resultados · relatório do dia" title={title} icon={FileBarChart2}
        description="Os palpites do bot, o ranking de suspeita do dia e, em cada jogo, o que o 7x viu antes do início comparado com o que aconteceu depois.">
        <nav className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Escolher o dia">
          <button type="button" onClick={() => setOffset((o) => o + 1)} className="inline-flex size-9 items-center justify-center rounded-lg border border-border hover:bg-muted" aria-label="Dia anterior"><ChevronLeft className="size-4" /></button>
          {Array.from({ length: 7 }, (_, i) => 6 - i).map((o) => {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - o);
            return (
              <button key={o} type="button" aria-pressed={o === offset} onClick={() => setOffset(o)}
                className={"min-h-9 rounded-lg border px-2.5 text-xs font-semibold " + (o === offset ? "border-primary/60 bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                {o === 0 ? "Hoje" : o === 1 ? "Ontem" : ddmm(d)}
              </button>
            );
          })}
          <button type="button" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 1))} className="inline-flex size-9 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-40" aria-label="Próximo dia"><ChevronRight className="size-4" /></button>
          {offset > 6 && <span className="ml-1 inline-flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="size-3.5" />{day.toLocaleDateString("pt-BR")}</span>}
        </nav>
      </TerminalPageIntro>

      {r?.bot && <BotPanel bot={r.bot} />}
      {q.isLoading && !r ? <p className="text-sm text-muted-foreground">Montando o relatório…</p>
        : q.isError ? <p className="text-sm text-red-300">Relatório indisponível agora. Tente de novo em instantes.</p>
        : !r || !r.totals.matches ? (
          <TerminalEmpty title="Nenhum resultado neste dia ainda">
            {r?.pending ? `${r.pending} jogo(s) acompanhado(s) ainda não terminaram.` : "Nenhum jogo com mercado na Polymarket foi acompanhado neste dia."}
          </TerminalEmpty>
        ) : (
          <>
            <Kpis r={r} />
            <section className={friendlyCard + " grid gap-4 lg:grid-cols-[1fr_1.1fr]"} aria-label="Leitura do dia">
              <div>
                <h2 className="flex items-center gap-2 text-base font-black"><Sparkles className="size-4 text-primary" aria-hidden="true" />Leitura do 7x</h2>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {r.opinion.map((o, i) => <li key={i} className="leading-snug">{o}</li>)}
                </ul>
                <SignalBars r={r} />
              </div>
              <SimChart curve={r.curve} />
            </section>
            <section className="space-y-2" aria-label="Jogos do dia">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">Ranking de suspeita · {r.totals.matches} jogo(s) encerrado(s){r.pending ? ` · ${r.pending} ainda em andamento ou por começar` : ""}</h2>
                <div className="flex gap-1" role="group" aria-label="Ordenar">
                  {([["suspeita", "Mais suspeitas"], ["horario", "Horário"]] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)}
                      className={"min-h-8 rounded-full border px-3 text-xs font-semibold " + (order === k ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{l}</button>
                  ))}
                </div>
              </div>
              {ranked.map((m, i) => <MatchRow key={m.matchId} m={m} rank={order === "suspeita" ? i + 1 : null} bot={botBy.get(m.matchId) ?? null} />)}
            </section>
            <p className="text-xs text-muted-foreground">
              Lado do dinheiro = o lado para onde o índice de fix viu o dinheiro ir ANTES do início (nada visto durante ou depois do jogo entra
              no acerto, nos alertas nem na simulação). "Suspeita de entrega" aparece só quando o índice
              chegou a Suspeita ou mais e aponta o time contra quem o dinheiro apostou: é um sinal para investigar, nunca uma prova.
            </p>
          </>
        )}
    </div>
  );
}

function Kpis({ r }: { r: DailyReport }) {
  const t = r.totals;
  const items = [
    { label: "Jogos analisados", value: String(t.matches), sub: `${usd(t.volumeUsd)} observados` },
    { label: "Lado do dinheiro venceu", value: t.withSide ? `${t.moneySideWon}/${t.withSide}` : "—", sub: t.withSide ? `${Math.round((t.moneySideWon / t.withSide) * 100)}% de acerto` : "sem lado claro", tone: t.withSide && t.moneySideWon / t.withSide >= 0.5 ? "text-emerald-300" : "text-red-300" },
    { label: "Alertas (Suspeita+)", value: t.alerts ? `${t.alertHits}/${t.alertResolved}` : "0", sub: t.alerts ? "confirmaram o lado apontado" : "nenhum jogo anormal" },
    { label: `Simulação US$ 10 por jogo`, value: t.simBets ? signed(t.simProfit) : "—", sub: t.simBets ? `${t.simBets} entradas · ${t.simStaked ? Math.round((t.simProfit / t.simStaked) * 100) : 0}%` : "sem preço de abertura", tone: t.simProfit >= 0 ? "text-emerald-300" : "text-red-300" },
  ];
  return (
    <section className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Resumo do dia">
      {items.map((k) => (
        <div key={k.label} className="rounded-2xl border border-border/75 bg-card/90 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{k.label}</p>
          <p className={"mt-1 font-mono text-2xl font-black tabular-nums " + (k.tone ?? "")}>{k.value}</p>
          <p className="text-xs text-muted-foreground">{k.sub}</p>
        </div>
      ))}
    </section>
  );
}

/** Why the money moved: how many matches had each kind of signal. */
function SignalBars({ r }: { r: DailyReport }) {
  const rows = r.rows;
  const items = [
    { icon: ShieldAlert, label: "Possíveis insiders", n: rows.filter((m) => m.wallets.insider.A + m.wallets.insider.B > 0).length, tone: "bg-red-500" },
    { icon: UserPlus, label: "Contas novas no lado do dinheiro", n: rows.filter((m) => m.wallets.nova.A + m.wallets.nova.B > 0).length, tone: "bg-amber-400" },
    { icon: Crown, label: "Carteira elite 👑 entrou", n: rows.filter((m) => m.elite.A + m.elite.B > 0).length, tone: "bg-yellow-300" },
    { icon: CircleDashed, label: "Carteiras trocaram de lado", n: rows.filter((m) => m.wallets.trocou > 0).length, tone: "bg-fuchsia-400" },
  ];
  const max = Math.max(1, rows.length);
  return (
    <div className="mt-4 space-y-1.5" aria-label="Sinais do dia por jogo">
      {items.map(({ icon: Icon, label, n, tone }) => (
        <div key={label} className="grid grid-cols-[1.2rem_1fr_auto] items-center gap-2 text-xs">
          <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-muted-foreground">{label}</p>
            <div className="mt-0.5 h-1.5 rounded-full bg-muted"><div className={"h-1.5 rounded-full " + tone} style={{ width: `${(n / max) * 100}%` }} /></div>
          </div>
          <span className="font-mono font-bold tabular-nums">{n}/{rows.length}</span>
        </div>
      ))}
    </div>
  );
}

/** Cumulative result of US$ 10 on the money side of each match, in kickoff order. */
function SimChart({ curve }: { curve: DailyReport["curve"] }) {
  const W = 520, H = 190, P = 18;
  const pts = useMemo(() => [{ cum: 0, won: true, label: "início", matchId: "" }, ...curve], [curve]);
  if (curve.length < 2) return <div className="flex items-center justify-center rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">O gráfico aparece com 2 ou mais jogos com preço de abertura.</div>;
  const vals = pts.map((p) => p.cum);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1;
  const x = (i: number) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - lo) / span) * (H - 2 * P);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.cum).toFixed(1)}`).join(" ");
  const last = vals[vals.length - 1]!;
  const best = Math.max(...vals), worst = Math.min(...vals);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Simulação: US$ 10 no lado do dinheiro de cada jogo</span>
        <span>pior {signed(worst)} · melhor {signed(best)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Resultado acumulado da simulação: ${signed(last)}`}>
        <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-border" strokeDasharray="4 4" />
        <path d={`${line} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} className={last >= 0 ? "fill-emerald-500/10" : "fill-red-500/10"} />
        <path d={line} fill="none" strokeWidth={2.5} className={last >= 0 ? "stroke-emerald-400" : "stroke-red-400"} strokeLinejoin="round" />
        {pts.slice(1).map((p, i) => (
          <circle key={p.matchId} cx={x(i + 1)} cy={y(p.cum)} r={4} className={p.won ? "fill-emerald-400" : "fill-red-400"}><title>{p.label}: {signed(p.cum)}</title></circle>
        ))}
      </svg>
      <p className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>1º jogo</span><span className={"font-mono font-bold " + (last >= 0 ? "text-emerald-300" : "text-red-300")}>{signed(last)}</span><span>último</span></p>
    </figure>
  );
}

type BotBlock = { picks: BotPickRow[]; day: BotScore; d7: BotScore; d30: BotScore };
const oddTxt = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const roiTxt = (x: number | null) => (x === null ? "—" : (x >= 0 ? "+" : "−") + Math.abs(Math.round(x * 100)) + "%");

/** The bot picks (fix-bot-v1): unit US$ 100, score of the day / 7 / 30 days and each pick of the day with its why. */
function BotPanel({ bot }: { bot: BotBlock }) {
  const cards: [string, BotScore][] = [["Hoje", bot.day], ["7 dias", bot.d7], ["30 dias", bot.d30]];
  return (
    <section className={friendlyCard + " space-y-3"} aria-label="Palpites do bot">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-black"><Target className="size-4 text-primary" aria-hidden="true" />Palpites do bot</h2>
        <p className="text-xs text-muted-foreground">Entra quando a partida chega a Suspeita alta (antes ou durante o jogo), no lado do dinheiro · unidade US$ 100 · simulado com a taxa da Polymarket</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {cards.map(([label, sc]) => (
          <div key={label} className="rounded-xl border border-border/70 bg-muted/10 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className={"mt-0.5 font-mono text-xl font-black tabular-nums " + (sc.profit > 0 ? "text-emerald-300" : sc.profit < 0 ? "text-red-300" : "")}>{sc.settled ? signed(sc.profit) : "—"}</p>
            <p className="text-xs text-muted-foreground">
              {sc.picks ? <>ROI <b className="text-foreground">{roiTxt(sc.roi)}</b> · {sc.won}/{sc.settled} acertos{sc.picks > sc.settled ? ` · ${sc.picks - sc.settled} em aberto` : ""}</> : "nenhum palpite"}
            </p>
            {sc.implied !== null && sc.edgePp !== null && <p className="text-[11px] text-muted-foreground">mercado dava {Math.round(sc.implied * 100)}% · vantagem {sc.edgePp >= 0 ? "+" : ""}{sc.edgePp.toLocaleString("pt-BR")} pp</p>}
          </div>
        ))}
      </div>
      {bot.picks.length > 0 && (
        <ul className="space-y-2">
          {bot.picks.map((p) => {
            const pr = botProfit(p);
            const a = p.analysis;
            return (
              <li key={p.matchId} className={"rounded-xl border p-3 " + (pr === null ? "border-border/70" : pr >= 0 ? "border-emerald-500/50" : "border-red-500/50")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: p.matchId }} className="font-black hover:underline">{p.match}</Link>
                  <span className={"font-mono text-sm font-black " + (pr === null ? "text-muted-foreground" : pr >= 0 ? "text-emerald-300" : "text-red-300")}>
                    {pr === null ? "em aberto" : `${pr >= 0 ? "✅" : "❌"} ${signed(pr)}`}
                  </span>
                </div>
                <p className="text-sm">🎯 {usd(p.stakeUsd)} em <b>{p.team}</b> a {oddTxt(p.price)} · {new Date(p.enteredAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · {p.stage === "live" ? "ao vivo" : "antes do jogo"}</p>
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  {a?.money6h.total ? <li>• Dinheiro nas 6 h antes: {usd(a.money6h.total)} de {a.money6h.wallets} carteira(s){a.money6h.sideShare !== null ? `, ${Math.round(a.money6h.sideShare * 100)}% em ${p.team}` : ""}</li> : null}
                  {a?.priceBefore != null && <li>• Odd de {p.team}: {oddTxt(a.priceBefore)} 6 h antes → {oddTxt(p.price)} na entrada</li>}
                  {(a?.reasons ?? []).map((t) => <li key={t}>• {t}</li>)}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function MatchRow({ m, rank, bot }: { m: DailyMatchRow; rank: number | null; bot: BotPickRow | null }) {
  const [open, setOpen] = useState(false);
  const name = (s: "A" | "B") => (s === "A" ? m.teamA : m.teamB);
  const win = m.winner ? name(m.winner) : null;
  const ok = m.moneySideWon;
  const chips: { text: string; tone: string }[] = [];
  for (const s of ["A", "B"] as const) {
    if (m.wallets.insider[s]) chips.push({ text: `${m.wallets.insider[s]} possível insider em ${name(s)}`, tone: "border-red-500/60 bg-red-500/10 text-red-200" });
    if (m.wallets.nova[s]) chips.push({ text: `${m.wallets.nova[s]} conta(s) nova(s) em ${name(s)}`, tone: "border-amber-500/50 text-amber-300" });
    if (m.elite[s] > 0) chips.push({ text: `👑 elite ${usd(m.elite[s])} em ${name(s)}`, tone: "border-yellow-400/50 text-yellow-200" });
  }
  if (m.wallets.trocou) chips.push({ text: `${m.wallets.trocou} trocou(aram) de lado`, tone: "border-fuchsia-500/50 text-fuchsia-300" });
  if (m.throwSuspect) chips.push({ text: `suspeita de entrega: ${name(m.throwSuspect)}`, tone: "border-orange-500/60 text-orange-300" });
  return (
    <article className={"flex gap-3 rounded-2xl border bg-card/90 p-3.5 " + (ok === true ? "border-l-4 border-l-emerald-500 border-border/70" : ok === false ? "border-l-4 border-l-red-500 border-border/70" : "border-border/70")}>
      {rank !== null && <span className="mt-0.5 w-6 shrink-0 text-center font-mono text-sm font-black text-muted-foreground">#{rank}</span>}
      <span className="mt-0.5 shrink-0" aria-label={ok === true ? "Lado do dinheiro venceu" : ok === false ? "Lado do dinheiro perdeu" : "Sem lado do dinheiro"}>
        {ok === true ? <CheckCircle2 className="size-6 text-emerald-400" /> : ok === false ? <XCircle className="size-6 text-red-400" /> : <CircleDashed className="size-6 text-muted-foreground" />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Link to="/partidas/$matchId" params={{ matchId: m.matchId }} className="font-black hover:underline">{m.teamA} x {m.teamB}{m.format ? ` (${m.format.toUpperCase()})` : ""}</Link>
          <span className="text-xs text-muted-foreground">{[m.tier ? TIER[m.tier.toLowerCase()] ?? m.tier : null, m.tournament, new Date(m.kickoffMs).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")}</span>
        </div>
        <p className="text-sm">
          {m.moneySide ? <>Dinheiro antes do jogo em <b>{name(m.moneySide)}</b>{m.peak?.totalUsd ? <span className="text-muted-foreground"> · {usd(m.peak.totalUsd)} no jogo</span> : null}</> : <span className="text-muted-foreground">Sem lado do dinheiro claro</span>}
          {m.pre && <span className={"ml-2 inline-flex rounded-full border px-2 py-0.5 align-middle text-[11px] font-bold " + LEVEL_TONE[m.pre.level]}>antes do jogo {m.pre.score} · {FIX_LEVEL_LABEL[m.pre.level]}</span>}
          {m.peak && (!m.pre || m.peak.score > m.pre.score) && <span className={"ml-1.5 inline-flex rounded-full border px-2 py-0.5 align-middle text-[11px] font-bold " + LEVEL_TONE[m.peak.level]}>pico ao vivo {m.peak.score}</span>}
        </p>
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          <div className="rounded-lg border border-border/60 bg-muted/10 p-2 text-xs">
            <p className="font-bold uppercase tracking-wide text-muted-foreground">Antes do jogo</p>
            <p>{m.pre ? <>Índice {m.pre.score} ({FIX_LEVEL_LABEL[m.pre.level]}){m.moneySide ? <> · dinheiro em <b>{name(m.moneySide)}</b></> : null}{m.pre.openA != null && m.moneySide ? ` · odd ${oddTxt(m.moneySide === "A" ? m.pre.openA : 1 - m.pre.openA)} na abertura` : ""}</> : "Sem leitura antes do início"}</p>
            {bot && <p className="font-semibold text-primary">🎯 Bot: {usd(bot.stakeUsd)} em {bot.team} a {oddTxt(bot.price)} ({bot.stage === "live" ? "ao vivo" : "antes"})</p>}
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/10 p-2 text-xs">
            <p className="font-bold uppercase tracking-wide text-muted-foreground">Depois</p>
            <p>{m.peak ? <>Pico {m.peak.score} ({FIX_LEVEL_LABEL[m.peak.level]}){m.peak.side ? <> · dinheiro em <b>{name(m.peak.side)}</b></> : null}</> : "Índice não calculado"}{win ? <> · <b>{win}</b> venceu</> : null}</p>
            <p className={ok === true ? "text-emerald-300" : ok === false ? "text-red-300" : "text-muted-foreground"}>
              {ok === true ? "A leitura de antes do jogo acertou." : ok === false ? "A leitura de antes do jogo errou." : "Sem lado para comparar."}
              {m.pre?.side && m.peak?.side && m.pre.side !== m.peak.side ? " O dinheiro mudou de lado durante o jogo." : ""}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Por quê: {m.why}</p>
        {chips.length > 0 && <div className="flex flex-wrap gap-1.5 pt-0.5">{chips.map((c) => <span key={c.text} className={"rounded-full border px-2 py-0.5 text-[11px] font-semibold " + c.tone}>{c.text}</span>)}</div>}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-primary hover:underline">
          <ChevronDown className={"size-3.5 transition-transform " + (open ? "rotate-180" : "")} aria-hidden="true" />{open ? "Fechar fases" : "Dinheiro por fase e gráfico da odd"}
        </button>
        {open && <Phases matchId={m.matchId} />}
      </div>
      <div className="shrink-0 text-right">
        <p className={"text-sm font-black " + (ok === true ? "text-emerald-300" : ok === false ? "text-red-300" : "")}>{win ? `${win} venceu` : "—"}</p>
        {m.score && <p className="font-mono text-xs text-muted-foreground">{m.score}</p>}
        {m.simProfit !== null && <p className={"mt-1 font-mono text-xs font-bold " + (m.simProfit >= 0 ? "text-emerald-300" : "text-red-300")}>{signed(m.simProfit)}</p>}
        <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: m.matchId }} className="mt-1 inline-block text-xs font-semibold text-primary hover:underline">Análise</Link>
      </div>
    </article>
  );
}

type PhasesData = { teamA: string; teamB: string; kickoffMs: number; alertMs: number | null; endMs: number;
  phases: { label: string; A: number; B: number; top: Record<"A" | "B", { wallet: string; usd: number }[]> }[];
  line: { t: number; p: number }[]; priceA: { before: number | null; alert: number | null; start: number | null } } | null;

/** Money by phase (6 h before the alert, alert → start, live) with the biggest wallets, and team A's odds line. */
function Phases({ matchId }: { matchId: string }) {
  const read = useServerFn(getMatchPhases);
  const q = useQuery({ queryKey: ["integrity", "match-phases-v2", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 5 * 60_000 });
  const d = q.data as PhasesData | undefined;
  if (q.isLoading) return <p className="text-xs text-muted-foreground">Carregando as fases…</p>;
  if (q.isError || !d) return <p className="text-xs text-muted-foreground">Sem operações suficientes para montar as fases deste jogo.</p>;
  const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
  return (
    <div className="space-y-2 pt-1">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-xs">
          <thead className="text-left text-muted-foreground">
            <tr><th className="py-1 pr-2 font-semibold">Fase</th><th className="py-1 pr-2 font-semibold">{d.teamA}</th><th className="py-1 pr-2 font-semibold">{d.teamB}</th><th className="py-1 font-semibold">Maiores carteiras ({d.teamA} | {d.teamB})</th></tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {d.phases.map((ph) => (
              <tr key={ph.label}>
                <td className="py-1.5 pr-2 font-semibold">{ph.label}</td>
                <td className={"py-1.5 pr-2 font-mono " + (ph.A > ph.B ? "text-emerald-300" : "")}>{usd(ph.A)}</td>
                <td className={"py-1.5 pr-2 font-mono " + (ph.B > ph.A ? "text-emerald-300" : "")}>{usd(ph.B)}</td>
                <td className="py-1.5 text-muted-foreground">{(["A", "B"] as const).map((s) => ph.top[s].map((t) => `${short(t.wallet)} ${usd(t.usd)}`).join(", ") || "—").join(" | ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <OddsChart d={d} />
    </div>
  );
}

function OddsChart({ d }: { d: NonNullable<PhasesData> }) {
  const W = 560, H = 140, P = 14;
  // Window: 8 h before the alert (or the start) until the end, so the pre-match drift and the live swing are readable.
  const from = Math.min(d.alertMs ?? d.kickoffMs, d.kickoffMs) - 8 * 3_600_000;
  const before = d.line.filter((q) => q.t < from);
  const pts = [...(before.length ? [{ t: from, p: before[before.length - 1]!.p }] : []), ...d.line.filter((q) => q.t >= from)];
  if (pts.length < 2) return null;
  const t0 = pts[0]!.t, t1 = Math.max(d.endMs, pts[pts.length - 1]!.t), span = t1 - t0 || 1;
  const x = (t: number) => P + ((t - t0) / span) * (W - 2 * P);
  const y = (p: number) => P + (1 - p) * (H - 2 * P);
  const path = pts.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}`).join(" ");
  const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const mark = (t: number, label: string, cls: string) => t >= t0 && t <= t1 ? (
    <g><line x1={x(t)} x2={x(t)} y1={P} y2={H - P} strokeDasharray="4 3" className={cls} /><text x={x(t) + 3} y={P + 9} className={"text-[10px] " + cls.replace("stroke", "fill")}>{label}</text></g>) : null;
  const pa = d.priceA;
  return (
    <figure>
      <figcaption className="mb-1 text-[11px] text-muted-foreground">
        Chance de {d.teamA} na série ao longo do tempo{pa.alert != null ? ` · alerta ${Math.round(pa.alert * 100)}%` : ""}{pa.start != null ? ` · início ${Math.round(pa.start * 100)}%` : ""}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Odds de ${d.teamA} ao longo da partida`}>
        <line x1={P} x2={W - P} y1={y(0.5)} y2={y(0.5)} className="stroke-border" strokeDasharray="2 4" />
        <path d={path} fill="none" strokeWidth={2} className="stroke-team-a" strokeLinejoin="round" />
        {d.alertMs != null && mark(d.alertMs, "alerta", "stroke-red-400")}
        {mark(d.kickoffMs, "início", "stroke-sky-400")}
      </svg>
      <p className="flex justify-between text-[10px] text-muted-foreground"><span>{hhmm(t0)}</span><span>{hhmm(t1)}</span></p>
    </figure>
  );
}
