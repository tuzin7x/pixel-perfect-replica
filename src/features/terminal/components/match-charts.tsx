import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMatchChart } from "@/lib/integrity-monitor.functions";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const head = "font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground";

/**
 * Fixers › jogo (owner 2026-11-26): money by hour of the last 6 days (no prices/odds in Fixers). Hover a cell to read it.
 */
export function MatchCharts({ matchId }: { matchId: string; teamA?: string }) {
  const read = useServerFn(getMatchChart);
  const q = useQuery({ queryKey: ["integrity", "chart-v1", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 30_000, refetchInterval: 60_000 });
  const d = q.data;
  if (!d) return null;
  return (
    // Fixers shows money, never odds (owner 2026-11-26: "fixers não tem que ter odd"): only the money heat map here.
    <Heat days={d.heat.days} cells={d.heat.cells} max={d.heat.max} />
  );
}

function Heat({ days, cells, max }: { days: string[]; cells: number[][]; max: number }) {
  const [hv, setHv] = useState<{ d: number; h: number } | null>(null);
  const W = 360, H = 150, L = 38, T = 4, B = 16, cw = (W - L) / 24, chh = (H - T - B) / days.length;
  const v = hv ? cells[hv.d]![hv.h]! : null;
  return (
    <section className="rounded-xl border border-border/60 bg-background/40 p-4" aria-label="Dinheiro por hora">
      <div className="flex items-baseline justify-between gap-2">
        <p className={head}>Dinheiro por hora · 6 dias</p>
        <p className="font-mono text-[11px] text-muted-foreground">{hv && v !== null ? `${days[hv.d]} ${String(hv.h).padStart(2, "0")}h · ${usd(v)}` : `pico ${usd(max)}`}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block h-auto w-full" onMouseLeave={() => setHv(null)} role="img" aria-label="Mapa de calor do dinheiro por hora">
        {cells.map((row, d) => (
          <g key={d}>
            <text x={L - 5} y={T + d * chh + chh / 2 + 3.5} textAnchor="end" className="fill-muted-foreground font-mono text-[9.5px]">{days[d]}</text>
            {row.map((x, h) => (
              <rect key={h} x={L + h * cw + 1} y={T + d * chh + 1} width={cw - 2} height={chh - 2} rx={2} fill="#e5173f"
                opacity={max > 0 ? 0.07 + (x / max) * 0.93 : 0.07} stroke={hv && hv.d === d && hv.h === h ? "#fff" : "none"} onMouseEnter={() => setHv({ d, h })} />
            ))}
          </g>
        ))}
        {[0, 6, 12, 18].map((h) => <text key={h} x={L + h * cw} y={H - 3} className="fill-muted-foreground font-mono text-[9.5px]">{String(h).padStart(2, "0")}h</text>)}
      </svg>
    </section>
  );
}
