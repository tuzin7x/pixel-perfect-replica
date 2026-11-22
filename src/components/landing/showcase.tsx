import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, XCircle } from "lucide-react";
import { Monogram } from "@/components/brand";
import { getPublicBotStats, type PublicBotStats } from "@/lib/public-stats.functions";
import { populationNote } from "@/lib/population-note";
import { cn } from "@/lib/utils";
import { wilson } from "@/lib/engine/calibration";

/** Real, aggregate bot scoreboard; refreshes every 30 s. */
export function usePublicBotStats() {
  const fetch = useServerFn(getPublicBotStats);
  return useQuery({ queryKey: ["public_bot_stats_v3"], queryFn: () => fetch(), staleTime: 60_000, refetchInterval: 120_000, retry: 1 }); // settlement runs every ~5 min
}

export const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "—" : (v * 100).toFixed(d).replace(".", ",") + "%");

/** Number that counts up to its value (and animates on every change). */
export function CountUp({ value, format, duration = 1400, className }: { value: number | null; format: (n: number) => string; duration?: number; className?: string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (value === null) return;
    if ((typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
        document.visibilityState === "hidden") {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now(), a = from.current, b = value;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration), e = 1 - Math.pow(1 - k, 3);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className={className}>{value === null ? "—" : format(shown)}</span>;
}

/** Big animated 7x emblem: orbiting rings, scan sweep and glow. */
export function HeroLogo({ size = 160 }: { size?: number }) {
  return (
    <span className="lp-logo relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden="true">
      <span className="lp-orbit absolute inset-0 rounded-full" />
      <span className="lp-orbit-rev absolute inset-[9%] rounded-full" />
      <span className="absolute inset-[16%] rounded-full bg-[#111318] shadow-[inset_0_0_30px_rgba(240,68,75,0.20)]" />
      <span className="lp-sweep absolute inset-[16%] overflow-hidden rounded-full" />
      <Monogram className="lp-mono relative h-[52%] w-[52%] drop-shadow-[0_0_18px_#ff5058]" />
      {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="lp-spark absolute size-1.5 rounded-full bg-rose-300 shadow-[0_0_8px_#f6f6f7]"
        style={{ ["--a" as string]: `${i * 60}deg`, animationDelay: `${i * 0.35}s` }} />)}
    </span>
  );
}

/** Real WinRate evolution, drawn on mount; dashed line = 50%. */
export function LiveChart({ series, height = 120 }: { series: PublicBotStats["series"]; height?: number }) {
  const W = 420, H = height, pts = series.length ? series : [];
  if (pts.length < 2) return <div className="flex items-center justify-center text-xs text-muted-foreground" style={{ height }}>aguardando resultados</div>;
  const lo = Math.max(0, Math.min(...pts.map((p) => p.winrate)) - 0.08), hi = Math.min(1, Math.max(...pts.map((p) => p.winrate)) + 0.08);
  const x = (i: number) => (i / (pts.length - 1)) * W, y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.winrate).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" style={{ height }} role="img" aria-label="Evolução real do WinRate do 7x">
      <defs>
        <linearGradient id="lpArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgba(255,80,88,0.25)" /><stop offset="1" stopColor="transparent" /></linearGradient>
        <linearGradient id="lpLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ff8b91" /><stop offset="0.6" stopColor="#f0444b" /><stop offset="1" stopColor="#f6f6f7" /></linearGradient>
      </defs>
      {0.5 > lo && 0.5 < hi && <line x1="0" x2={W} y1={y(0.5)} y2={y(0.5)} stroke="rgba(255,255,255,0.18)" strokeDasharray="4 5" />}
      <path d={`${d} L${W},${H} L0,${H} Z`} fill="url(#lpArea)" className="lp-area" />
      <path d={d} fill="none" stroke="url(#lpLine)" strokeWidth="2.6" strokeLinejoin="round" pathLength={1} className="lp-draw" style={{ filter: "drop-shadow(0 0 6px #ff858a)" }} />
      <circle cx={x(pts.length - 1)} cy={y(last.winrate)} r="9" fill="#f6f6f7" opacity="0.25" className="lp-ping" />
      <circle cx={x(pts.length - 1)} cy={y(last.winrate)} r="4" fill="#fff" style={{ filter: "drop-shadow(0 0 6px #f6f6f7)" }} />
    </svg>
  );
}

/** Endless marquee of the latest real results. */
export function ResultsTicker({ items }: { items: PublicBotStats["recent"] }) {
  if (!items.length) return null;
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden border-y border-white/10 bg-black/40 py-3 backdrop-blur" aria-label="Últimos resultados do 7x">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-[#08090c] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-[#08090c] to-transparent" />
      <div className="lp-marquee flex w-max gap-8">
        {row.map((r, i) => (
          <span key={r.id + i} className="flex items-center gap-2 whitespace-nowrap text-sm">
            {r.outcome === "won" ? <CheckCircle2 className="size-4 text-success" aria-hidden="true" /> : <XCircle className="size-4 text-destructive" aria-hidden="true" />}
            <b className={r.outcome === "won" ? "text-emerald-300" : "text-rose-300"}>{r.picked}</b>
            <span className="text-muted-foreground">vs {r.opponent}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Glass scoreboard card with live WinRate, chart and splits. */
export function LiveScoreCard({ s, compact = false }: { s: PublicBotStats | undefined; compact?: boolean }) {
  const ci = s ? wilson(s.won, s.won + s.lost) : null;
  const bo3n = s ? s.bo3.won + s.bo3.lost : 0, bo1n = s ? s.bo1.won + s.bo1.lost : 0;
  const [ago, setAgo] = useState(0);
  useEffect(() => { setAgo(0); const t = setInterval(() => setAgo((a) => a + 15), 15_000); return () => clearInterval(t); }, [s?.updatedAt]);
  return (
    <div className="lp-card relative rounded-3xl p-[1.5px]">
      <div className="relative overflow-hidden rounded-3xl bg-[#111318]/90 p-5 backdrop-blur-xl sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 size-64 rounded-full bg-rose-700/10 blur-3xl" />
        <div className="relative flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#ff858a]">
            <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
            WinRate com resultados verificados
          </p>
          <span className="text-xs text-muted-foreground">atualizado há {ago}s</span>
        </div>
        <div className="relative mt-2 flex items-end gap-3">
          <CountUp value={s?.winrate ?? null} format={(n) => pct(n)} className={cn("bg-gradient-to-r from-white via-rose-100 to-zinc-100 bg-clip-text font-display font-black tabular-nums text-transparent", compact ? "text-5xl" : "text-6xl sm:text-7xl")} />
          <span className="mb-2 text-xs text-muted-foreground">{s ? `${s.won + s.lost} palpites resolvidos${ci ? ` · IC95 ${pct(ci.lo)}–${pct(ci.hi)}` : ""}` : "carregando…"}</span>
        </div>
        <div className="relative mt-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-success/15 px-2.5 py-1 font-bold text-success ring-1 ring-success/40"><CountUp value={s?.won ?? null} format={(n) => String(Math.round(n))} /> vitórias</span>
          <span className="rounded-full bg-white/5 px-2.5 py-1 font-semibold text-muted-foreground ring-1 ring-white/10"><CountUp value={s?.lost ?? null} format={(n) => String(Math.round(n))} /> derrotas</span>
          {bo3n > 0 && <span className="rounded-full bg-white/5 px-2.5 py-1 font-semibold text-muted-foreground ring-1 ring-white/10">BO3 {pct(s!.bo3.won / bo3n)}</span>}
          {bo1n > 0 && <span className="rounded-full bg-white/5 px-2.5 py-1 font-semibold text-muted-foreground ring-1 ring-white/10">BO1 {pct(s!.bo1.won / bo1n)}</span>}
        </div>
        <div className="relative mt-4">{s && <LiveChart key={s.updatedAt} series={s.series} height={compact ? 90 : 130} />}</div>
        {s?.population && <p className="relative mt-3 text-xs leading-snug text-muted-foreground">{populationNote(s.population)}</p>}
        {!compact && s && (
          <div className="relative mt-4 grid grid-cols-3 gap-2 text-center">
            {[["Ao vivo agora", s.live, "text-emerald-300"], ["Jogos nas próximas 24h", s.upcoming24h, "text-zinc-200"], ["Palpites aguardando", s.pending, "text-amber-300"]].filter(([, value]) => Number(value) > 0).map(([l, v, c]) => (
              <div key={String(l)} className="rounded-xl bg-white/[0.04] p-2.5 ring-1 ring-white/10">
                <CountUp value={Number(v)} format={(n) => String(Math.round(n))} className={cn("font-display text-2xl font-black tabular-nums", String(c))} />
                <p className="text-xs text-muted-foreground">{l}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
