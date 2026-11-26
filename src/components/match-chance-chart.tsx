import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

/**
 * "Chance de <time> ao longo do jogo" (owner 2026-11-26, approved image of the match page): the public Polymarket
 * price history of team 1's series token (CLOB prices-history, last 24 h, 5-min points), read in the browser.
 * Display only (R52/R62): the market's own price, never a pick, result or model input; hidden without data.
 */
interface Point { t: number; p: number }

async function readHistory(tokenId: string): Promise<Point[]> {
  const r = await fetch(`https://clob.polymarket.com/prices-history?market=${encodeURIComponent(tokenId)}&interval=1d&fidelity=5`, { cache: "no-store" });
  if (!r.ok) return [];
  const body = (await r.json()) as { history?: { t: number; p: number }[] };
  return (body.history ?? []).filter((x) => Number.isFinite(x.t) && x.p > 0 && x.p < 1).map((x) => ({ t: x.t * 1000, p: x.p }));
}

export function MatchChanceChart({ tokenId, team, kickoff, live, tz }: {
  tokenId: string | null | undefined; team: string; kickoff: string | null | undefined; live: boolean; tz: string;
}) {
  const q = useQuery({
    queryKey: ["chance-history-v1", tokenId],
    queryFn: () => readHistory(tokenId!),
    enabled: !!tokenId,
    staleTime: 30_000,
    refetchInterval: live ? 60_000 : 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: 1,
    meta: { persist: false },
  });
  const [hover, setHover] = useState<number | null>(null);
  const pts = q.data ?? [];
  const W = 800, H = 190, L = 34, R = 10, T = 16, B = 22;
  const view = useMemo(() => {
    if (pts.length < 2) return null;
    const t0 = pts[0]!.t, t1 = pts[pts.length - 1]!.t;
    const ps = pts.map((x) => x.p);
    const lo = Math.max(0, Math.floor((Math.min(...ps) - 0.05) * 10) / 10);
    const hi = Math.min(1, Math.ceil((Math.max(...ps) + 0.05) * 10) / 10);
    const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (p: number) => T + (1 - (p - lo) / Math.max(0.01, hi - lo)) * (H - T - B);
    const line = pts.map((d, i) => `${i ? "L" : "M"}${x(d.t).toFixed(1)},${y(d.p).toFixed(1)}`).join("");
    const area = `${line}L${x(t1).toFixed(1)},${H - B}L${x(t0).toFixed(1)},${H - B}Z`;
    const ko = kickoff ? Date.parse(kickoff) : NaN;
    return { t0, t1, lo, hi, x, y, line, area, ko: Number.isFinite(ko) && ko > t0 && ko < t1 ? x(ko) : null };
  }, [pts, kickoff]);
  if (!tokenId || !view) return null;
  const hhmm = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const last = pts[pts.length - 1]!;
  const shown = hover !== null ? pts[hover]! : last;
  const ticks = [view.lo, (view.lo + view.hi) / 2, view.hi];
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = view.t0 + ((((e.clientX - box.left) / box.width) * W - L) / (W - L - R)) * (view.t1 - view.t0);
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i]!.t - t) < Math.abs(pts[best]!.t - t)) best = i;
    setHover(best);
  };
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4" aria-label={`Chance de ${team} ao longo do jogo`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 truncate font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Chance de {team} ao longo do jogo</h2>
        <p className="shrink-0 font-mono text-xs"><b className="text-team-a">{Math.round(shown.p * 100)}%</b> <span className="text-muted-foreground">· {hhmm.format(shown.t)}{live && hover === null ? " · ao vivo" : ""}</span></p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block h-auto w-full" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
        aria-label={`Chance de ${team} pelo preço da Polymarket: agora ${Math.round(last.p * 100)}%`}>
        <defs>
          <linearGradient id="chance-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#e5173f" stopOpacity=".35" /><stop offset="100%" stopColor="#e5173f" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((p) => (
          <g key={p}>
            <line x1={L} x2={W - R} y1={view.y(p)} y2={view.y(p)} stroke="currentColor" className="text-border" strokeDasharray="3 5" />
            <text x={L - 6} y={view.y(p) + 3.5} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">{Math.round(p * 100)}%</text>
          </g>
        ))}
        {view.ko !== null && (
          <g>
            <line x1={view.ko} x2={view.ko} y1={T - 6} y2={H - B} stroke="currentColor" className="text-muted-foreground" strokeDasharray="3 4" />
            <text x={view.ko + 4} y={T} className="fill-muted-foreground font-mono text-[9.5px]">INÍCIO</text>
          </g>
        )}
        <path d={view.area} fill="url(#chance-fill)" />
        <path d={view.line} fill="none" stroke="#ff4d6d" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={view.x(shown.t)} cy={view.y(shown.p)} r="4.5" fill="#ff4d6d" stroke="#fff" strokeWidth="1.5" />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const t = view.t0 + f * (view.t1 - view.t0);
          return <text key={f} x={view.x(t)} y={H - 5} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} className="fill-muted-foreground font-mono text-[10px]">{f === 1 && live ? "agora" : hhmm.format(t)}</text>;
        })}
      </svg>
      <p className="mt-1 text-[10px] text-muted-foreground">Preço da Polymarket (últimas 24 h). Passe o mouse para ver cada momento.</p>
    </section>
  );
}
