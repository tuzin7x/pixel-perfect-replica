import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { getPickDetail } from "@/lib/live-board.functions";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const signed = (x: number) => (x >= 0 ? "+" : "−") + "US$ " + Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const odd = (p: number) => (p > 0 ? (1 / p).toFixed(2).replace(".", ",") : "—");
const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
type Detail = NonNullable<Awaited<ReturnType<typeof getPickDetail>>>;
const WHO = { elite: ["👑 ELITE", "border-yellow-400/60 bg-yellow-400/10 text-yellow-200"], nova: ["CONTA NOVA", "border-orange-400/60 bg-orange-400/10 text-orange-200"], grande: ["BALEIA", "border-slate-400/50 bg-slate-400/10 text-slate-200"] } as const;
const ACTION: Record<string, string> = { entrar: "border-violet-500/60 bg-violet-500/10", reforcar: "border-emerald-500/60 bg-emerald-500/10", vender: "border-red-500/60 bg-red-500/10", observar: "border-border bg-muted/20", segurar: "border-sky-500/40 bg-sky-500/10", passar: "border-amber-500/60 bg-amber-500/10" };

/**
 * One bot pick, interactive (owner 2026-11-25: "algo em que eu possa mexer no gráfico, saber como o bot pensou, mexer
 * nas estatísticas"): live state and result, a chart of the chosen side with hover (time, odd, chance, money), the
 * alert / start / reinforcement / sale marks, and tabs with the bot's reasoning, who entered, money by phase and why.
 */
export function PickPanel({ matchId }: { matchId: string }) {
  const read = useServerFn(getPickDetail);
  const q = useQuery({ queryKey: ["pick-detail-v1", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 15_000,
    refetchInterval: (s) => (s.state.data && s.state.data.status === "finished" ? false : 20_000), placeholderData: (x) => x, meta: { persist: false } });
  const d = q.data as Detail | null | undefined;
  const [expanded, setExpanded] = useState(false);
  if (q.isLoading && !d) return <div className="h-16 animate-pulse rounded-2xl border border-border/60 bg-muted/10" />;
  if (!d) return null;
  const open = d.profit === null;
  const shares = d.entry.stakeUsd / d.entry.price + d.moves.filter((m) => m.kind === "reforco").reduce((s, m) => s + m.shares, 0);
  const sold = d.moves.find((m) => m.kind === "venda");
  const valueNow = open && !sold && d.nowPrice ? shares * d.nowPrice : null;
  const staked = d.entry.stakeUsd + d.moves.filter((m) => m.kind === "reforco").reduce((s, m) => s + m.usd, 0);
  const status = d.status === "live" && d.live ? `AO VIVO · Mapa ${d.live.map ?? "?"}${d.live.rounds ? ` · ${d.live.rounds[0]}–${d.live.rounds[1]}` : ""} · série ${d.live.series[0]}–${d.live.series[1]}`
    : d.status === "live" ? "AO VIVO" : d.status === "finished" ? `Encerrado${d.score ? ` · ${d.score[0]}–${d.score[1]}` : ""}` : "Antes do jogo";
  const won = d.profit !== null && d.profit >= 0;
  // Green when in profit, red when losing (owner 2026-11-25), live or settled.
  const pnl = open ? (valueNow !== null ? valueNow - staked : null) : d.profit!;
  const verdict = open ? (sold ? "VENDIDO" : d.status === "live" ? "AO VIVO" : "EM JOGO") : won ? "GANHOU" : "PERDEU";
  const tone = open ? "text-violet-300" : won ? "text-emerald-300" : "text-red-300";
  const day = new Date(d.entry.at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return (
    <article className={"overflow-hidden rounded-xl border border-l-4 border-border/60 bg-card/90 " + (open ? "border-l-violet-400" : won ? "border-l-emerald-400" : "border-l-red-400")} aria-label={`Palpite em ${d.teamA} x ${d.teamB}`}>
      {/* Compact row (owner 2026-11-25: "quadradinho pequeno minimalista"); a click opens the details. */}
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-left hover:bg-muted/10 sm:flex-nowrap sm:px-4">
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>{day} · {hhmm(d.entry.at)}</span>
            <span className="rounded bg-muted px-1.5 py-px text-[10px] font-bold text-foreground">CS2</span>
            {d.tournament && <span className="truncate">{d.tournament}</span>}
          </p>
          <p className="truncate text-sm font-bold">
            {d.teamA} <span className="font-normal text-muted-foreground">vs</span> {d.teamB}
            {d.format && <span className="font-normal text-muted-foreground"> ({d.format.toUpperCase()})</span>}
            <span className={"ml-1.5 text-[11px] font-semibold " + (d.status === "live" ? "text-red-300" : "text-muted-foreground")}>· {d.status === "live" ? "🔴 " : ""}{status}</span>
          </p>
        </div>
        <div className="min-w-[7.5rem] rounded-lg bg-muted/40 px-3 py-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Palpite</p>
          <p className="truncate text-sm font-black">{d.team}</p>
          <p className="text-[11px] text-muted-foreground">@ {odd(d.entry.price)} · {usd(staked)}</p>
        </div>
        <div className="ml-auto w-24 text-right sm:ml-0">
          <p className={"text-[11px] font-black tracking-wide " + tone}>{verdict}</p>
          <p className={"font-mono text-base font-black tabular-nums " + (pnl === null ? "" : pnl >= 0 ? "text-emerald-300" : "text-red-300")}>{pnl === null ? "—" : signed(pnl)}</p>
        </div>
        <ChevronDown className={"size-4 shrink-0 text-muted-foreground transition-transform " + (expanded ? "rotate-180" : "")} aria-hidden="true" />
      </button>
      {expanded && <div className="border-t border-border/50">
      <div className="flex flex-wrap gap-2 px-4 pt-3 text-xs">
        <span className="rounded-full border border-violet-500/60 bg-violet-500/10 px-2.5 py-1 font-semibold">🎯 {hhmm(d.entry.at)} · {usd(d.entry.stakeUsd)} em {d.team} @ {odd(d.entry.price)}</span>
        {d.moves.map((m) => (
          <span key={m.kind} className={"rounded-full border px-2.5 py-1 font-semibold " + (m.kind === "venda" ? "border-red-500/60 bg-red-500/10" : "border-emerald-500/60 bg-emerald-500/10")}>
            {m.kind === "venda" ? `🔻 ${hhmm(m.at)} · vendeu tudo @ ${odd(m.price)}` : `➕ ${hhmm(m.at)} · +${usd(m.usd)} @ ${odd(m.price)}`}
          </span>
        ))}
        {!open && !sold && (
          <span className={"rounded-full border px-2.5 py-1 font-semibold " + (won ? "border-emerald-500/60 bg-emerald-500/10" : "border-red-500/60 bg-red-500/10")}>
            🏁 fim · fechou @ {won ? "1,00" : "0"} · {won ? `recebeu ${usd(staked + d.profit!)}` : "não recebeu nada"}
          </span>
        )}
        {d.nowPrice && open && !sold && <span className="rounded-full border border-border px-2.5 py-1">agora @ {odd(d.nowPrice)} ({Math.round(d.nowPrice * 100)}%)</span>}
        {d.url && <a href={d.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-semibold text-primary hover:underline">Polymarket <ExternalLink className="size-3" /></a>}
      </div>
      {d.chart && d.chart.line.length > 1 && <PickChart d={d} />}
      <Tabs d={d} />
      </div>}
    </article>
  );
}

function PickChart({ d }: { d: Detail }) {
  const c = d.chart!;
  const [range, setRange] = useState<"tudo" | "alerta" | "vivo">("alerta");
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const from = range === "tudo" ? c.line[0]!.t : range === "alerta" ? d.entry.at - 3 * 3_600_000 : Math.min(c.kickoffMs, c.endMs - 60_000);
  // Finished and held to the end: the line closes at 100% (won) or 0% (lost) at the end mark.
  const settle = d.status === "finished" && d.profit !== null && !d.moves.some((m) => m.kind === "venda") ? (d.profit >= 0 ? 1 : 0) : null;
  const line = useMemo(() => {
    const xs = c.line.filter((q) => q.t >= from);
    return settle !== null && xs.length && c.endMs > xs[xs.length - 1]!.t ? [...xs, { ...xs[xs.length - 1]!, t: c.endMs, p: settle }] : xs;
  }, [c.line, c.endMs, from, settle]);
  const bars = useMemo(() => c.bars.filter((b) => b.t >= from - 30 * 60_000), [c.bars, from]);
  if (line.length < 2) return <p className="px-4 py-6 text-sm text-muted-foreground">Ainda sem negócios suficientes nesse período.</p>;
  const W = 900, H = 170, L = 40, R = 10, T = 14, B = 22, BAR = 30;
  const t0 = line[0]!.t, t1 = Math.max(c.endMs, line[line.length - 1]!.t), span = t1 - t0 || 1;
  const x = (t: number) => L + ((t - t0) / span) * (W - L - R);
  const ps = line.map((q) => q.p).concat(d.entry.price);
  let lo = Math.max(0, Math.min(...ps) - 0.04), hi = Math.min(1, Math.max(...ps) + 0.04);
  if (hi - lo < 0.12) { const m = (hi + lo) / 2; lo = Math.max(0, m - 0.06); hi = Math.min(1, m + 0.06); }
  const y = (p: number) => T + (1 - (p - lo) / (hi - lo)) * (H - T - B - BAR);
  const path = line.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}`).join(" ");
  const area = `${path} L${x(line[line.length - 1]!.t).toFixed(1)},${H - B - BAR} L${x(line[0]!.t).toFixed(1)},${H - B - BAR} Z`;
  const maxBar = Math.max(1, ...bars.map((b) => b.usd));
  const bw = Math.max(2, ((30 * 60_000) / span) * (W - L - R) * 0.7);
  const marks: { t: number; label: string; cls: string }[] = [
    { t: d.entry.at, label: "alerta", cls: "stroke-red-400 fill-red-400" },
    { t: c.kickoffMs, label: "início", cls: "stroke-sky-400 fill-sky-400" },
    ...d.moves.map((m) => ({ t: m.at, label: m.kind === "venda" ? "venda" : "reforço", cls: m.kind === "venda" ? "stroke-rose-400 fill-rose-400" : "stroke-emerald-400 fill-emerald-400" })),
    ...(d.status === "finished" ? [{ t: c.endMs, label: "fim", cls: "stroke-amber-300 fill-amber-300" }] : []),
  ].filter((m) => m.t >= t0 && m.t <= t1);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const t = t0 + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * span;
    let best = 0;
    for (let i = 1; i < line.length; i++) if (Math.abs(line[i]!.t - t) < Math.abs(line[best]!.t - t)) best = i;
    setHover(best);
  };
  const h = hover !== null ? line[hover] : null;
  const hb = h ? bars.find((b) => h.t >= b.t && h.t < b.t + 30 * 60_000) : null;
  return (
    <div className="px-4 pt-3">
      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-semibold">Chance de {d.team}</span>
        <span className="text-muted-foreground">· barras = dinheiro a cada 30 min</span>
        <div className="ml-auto flex gap-1" role="group" aria-label="Período">
          {([["alerta", "Desde o alerta"], ["vivo", "Ao vivo"], ["tudo", "Tudo"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={range === k} onClick={() => { setRange(k); setHover(null); }}
              className={"min-h-8 rounded-full border px-2.5 font-semibold " + (range === k ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{l}</button>
          ))}
        </div>
      </div>
      <div className="relative">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="h-auto max-h-44 w-full touch-none select-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}
          role="img" aria-label={`Chance de ${d.team} ao longo do tempo`}>
          <defs><linearGradient id={`pa-${d.matchId}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a78bfa" stopOpacity="0.35" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></linearGradient></defs>
          {[0, 0.5, 1].map((k) => { const p = lo + (hi - lo) * k; return (
            <g key={k}><line x1={L} x2={W - R} y1={y(p)} y2={y(p)} className="stroke-border" strokeDasharray="3 5" />
              <text x={L - 6} y={y(p) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">{Math.round(p * 100)}%</text></g>); })}
          {bars.map((b) => { const bh = (b.usd / maxBar) * (BAR - 6); return bh > 0.5 ? <rect key={b.t} x={x(b.t)} y={H - B - bh} width={bw} height={bh} rx={2} className="fill-violet-500/30" /> : null; })}
          <path d={area} fill={`url(#pa-${d.matchId})`} />
          <path d={path} fill="none" strokeWidth={2.5} className="stroke-violet-300" strokeLinejoin="round" />
          {marks.map((m) => (
            <g key={m.label + m.t}><line x1={x(m.t)} x2={x(m.t)} y1={T} y2={H - B} className={m.cls} strokeDasharray="5 4" strokeWidth={1.5} />
              <text x={x(m.t) + 4} y={T + 10} className={m.cls.split(" ")[1] + " text-[11px] font-bold"} stroke="none">{m.label}</text></g>
          ))}
          <circle cx={x(d.entry.at)} cy={y(d.entry.price)} r={5} className="fill-red-400 stroke-background" strokeWidth={2} />
          {h && <><line x1={x(h.t)} x2={x(h.t)} y1={T} y2={H - B} className="stroke-foreground/50" /><circle cx={x(h.t)} cy={y(h.p)} r={4.5} className="fill-violet-200" /></>}
          <text x={L} y={H - 6} className="fill-muted-foreground text-[11px]">{hhmm(t0)}</text>
          <text x={W - R} y={H - 6} textAnchor="end" className="fill-muted-foreground text-[11px]">{hhmm(t1)}</text>
        </svg>
        {h && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-border bg-popover/95 px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: `${Math.min(78, Math.max(2, (x(h.t) / W) * 100 - 10))}%` }}>
            <p className="font-bold">{hhmm(h.t)}</p>
            <p>odd {odd(h.p)} · {Math.round(h.p * 100)}%</p>
            {hb && <p className="text-muted-foreground">{usd(hb.usd)} negociados</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Tabs({ d }: { d: Detail }) {
  const tabs = [["pensou", "Como o bot pensou"], ["quem", "Quem entrou"], ["fases", "Dinheiro por fase"], ["porque", d.status === "finished" ? "Por que ganhou/perdeu" : "Por que entrou"]] as const;
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("pensou");
  const [chatOpen, setChatOpen] = useState(false);
  const a = d.entry.analysis as { money6h?: { total: number; wallets: number; sideShare: number | null }; priceBefore?: number | null; reasons?: string[] } | null;
  return (
    <div className="px-4 pb-4 pt-2">
      <div className="mb-2 flex gap-1 overflow-x-auto border-b pb-1.5" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={"min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold " + (tab === k ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>
        ))}
      </div>
      {tab === "pensou" && (
        <>
          <ol className="space-y-1">
            {!d.chat.length && <li className="text-xs text-muted-foreground">O bot ainda não escreveu sobre este jogo.</li>}
            {(chatOpen ? d.chat : d.chat.slice(-1)).map((m: Detail["chat"][number]) => (
              <li key={m.key} className={"flex gap-2 rounded-xl border px-2.5 py-1.5 " + (m.action ? ACTION[m.action] ?? "border-border/60" : "border-border/50")}>
                <Bot className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2 text-[10px] text-muted-foreground"><span>{m.state}</span><time>{hhmm(m.at)}</time></p>
                  <p className={"text-[13px] leading-snug " + (m.kind === "call" ? "font-semibold" : "")}>{m.text}</p>
                </div>
              </li>
            ))}
          </ol>
          {d.chat.length > 1 && (
            <button type="button" aria-expanded={chatOpen} onClick={() => setChatOpen((o) => !o)}
              className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:text-foreground">
              {chatOpen ? <><ChevronUp className="size-3.5" />Ocultar conversa</> : <><ChevronDown className="size-3.5" />Abrir conversa inteira ({d.chat.length} mensagens)</>}
            </button>
          )}
        </>
      )}
      {tab === "quem" && (
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {!d.who.length && <li className="text-xs text-muted-foreground">Nenhuma carteira com US$ 100+ sozinha neste lado até o alerta.</li>}
          {d.who.map((w) => (
            <li key={w.wallet} className="flex items-center gap-2 rounded-xl border border-border/60 px-2.5 py-2">
              <span className={"rounded-full border px-2 py-0.5 text-[10px] font-bold " + WHO[w.kind][1]}>{WHO[w.kind][0]}</span>
              <Link to="/pro-terminal/wallets/$address" params={{ address: w.wallet }} className="min-w-0 flex-1 truncate font-semibold hover:underline">{w.name}</Link>
              <span className="font-mono text-sm font-bold">{usd(w.usd)}</span>
            </li>
          ))}
        </ul>
      )}
      {tab === "fases" && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1 pr-2">Fase</th><th className="py-1 pr-2">{d.teamA}</th><th className="py-1 pr-2">{d.teamB}</th><th className="py-1">Lado do dinheiro</th></tr></thead>
            <tbody className="divide-y divide-border/50">
              {d.phases.map((ph) => {
                const tot = ph.A + ph.B;
                return (
                  <tr key={ph.label}>
                    <td className="py-1.5 pr-2 font-semibold">{ph.label}</td>
                    <td className={"py-1.5 pr-2 font-mono " + (ph.A > ph.B ? "text-emerald-300" : "")}>{usd(ph.A)}</td>
                    <td className={"py-1.5 pr-2 font-mono " + (ph.B > ph.A ? "text-emerald-300" : "")}>{usd(ph.B)}</td>
                    <td className="py-1.5">
                      {tot ? <div className="flex h-2 w-32 overflow-hidden rounded-full bg-muted"><div className="bg-team-a" style={{ width: `${(ph.A / tot) * 100}%` }} /><div className="bg-team-b" style={{ width: `${(ph.B / tot) * 100}%` }} /></div> : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {tab === "porque" && (
        <ul className="space-y-1 text-sm">
          {(d.status === "finished" ? d.why : [
            a?.money6h?.total ? `${usd(a.money6h.total)} nas 6 h antes, de ${a.money6h.wallets} carteiras${a.money6h.sideShare !== null ? `, ${Math.round((a.money6h.sideShare ?? 0) * 100)}% em ${d.team}` : ""}.` : null,
            a?.priceBefore ? `A odd de ${d.team} foi de ${odd(a.priceBefore)} para ${odd(d.entry.price)}.` : null,
            ...(a?.reasons ?? []),
            `Índice de fix ${d.entry.score} (Suspeita alta) ${d.entry.stage === "live" ? "durante o jogo" : "antes do jogo"}.`,
          ]).filter(Boolean).map((t) => <li key={t as string} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />{t}</li>)}
        </ul>
      )}
    </div>
  );
}
