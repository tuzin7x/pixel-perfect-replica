import { useMemo } from "react";
import { Swords } from "lucide-react";
import { teamSeriesHistory, type HistorySeriesInput, type TeamSeriesItem } from "@/lib/engine/team-history";

/**
 * "Duelo dos times" (owner 2026-11-25: "um gráfico daora falando sobre os dois times"): the two teams side by side from
 * their last 10 finished series — wins, maps won, current streak, head-to-head — as mirrored bars, and the momentum of
 * each team (running wins minus losses) as two lines. Official results only; display.
 */
export function TeamDuel({ teamA, teamB, idA, idB, games, h2h, before }: {
  teamA: string; teamB: string; idA: string | null; idB: string | null;
  games: readonly HistorySeriesInput[]; h2h: readonly HistorySeriesInput[]; before: string | null;
}) {
  const a = useMemo(() => teamSeriesHistory(games, idA, before, 10), [games, idA, before]);
  const b = useMemo(() => teamSeriesHistory(games, idB, before, 10), [games, idB, before]);
  if (!a.length && !b.length) return null;
  const wins = (xs: TeamSeriesItem[]) => xs.filter((x) => x.result === "W").length;
  const maps = (xs: TeamSeriesItem[]) => { const f = xs.reduce((s, x) => s + x.scoreFor, 0), g = xs.reduce((s, x) => s + x.scoreAgainst, 0); return f + g ? f / (f + g) : 0; };
  const streak = (xs: TeamSeriesItem[]) => { if (!xs.length) return 0; const r = xs[0]!.result; let n = 0; for (const x of xs) { if (x.result !== r) break; n++; } return r === "W" ? n : -n; };
  const h2hA = h2h.filter((g) => (g.team1_id === idA ? (g.team1_score ?? 0) > (g.team2_score ?? 0) : (g.team2_score ?? 0) > (g.team1_score ?? 0))).length;
  const rows: { label: string; A: number; B: number; fmt: (v: number) => string }[] = [
    { label: "Vitórias (últimas 10)", A: a.length ? wins(a) / a.length : 0, B: b.length ? wins(b) / b.length : 0, fmt: (v) => `${Math.round(v * 100)}%` },
    { label: "Mapas ganhos", A: maps(a), B: maps(b), fmt: (v) => `${Math.round(v * 100)}%` },
    { label: "Sequência atual", A: streak(a), B: streak(b), fmt: (v) => (v > 0 ? `${v}V` : v < 0 ? `${-v}D` : "—") },
    ...(h2h.length ? [{ label: "Confronto direto", A: h2hA, B: h2h.length - h2hA, fmt: (v: number) => String(v) }] : []),
  ];
  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card" aria-label="Duelo dos times">
      <header className="flex items-center gap-2 border-b bg-muted/10 px-3 py-2">
        <Swords className="size-3.5 text-primary" aria-hidden="true" />
        <h3 className="text-xs font-semibold">Duelo dos times</h3>
        <span className="ml-auto text-[10px] text-muted-foreground">últimas 10 séries</span>
      </header>
      <div className="space-y-2.5 px-3 py-3">
        <div className="flex justify-between text-xs font-bold"><span className="text-team-a">{teamA}</span><span className="text-team-b">{teamB}</span></div>
        {rows.map((r) => {
          const max = Math.max(Math.abs(r.A), Math.abs(r.B), r.label === "Sequência atual" ? 3 : 0.0001);
          const w = (v: number) => `${Math.max(0, v / max) * 100}%`;
          return (
            <div key={r.label}>
              <p className="mb-0.5 text-center text-[10px] uppercase tracking-wide text-muted-foreground">{r.label}</p>
              <div className="grid grid-cols-[2.6rem_1fr_1fr_2.6rem] items-center gap-1.5 text-xs">
                <span className={"text-right font-mono font-bold " + (r.A > r.B ? "text-foreground" : "text-muted-foreground")}>{r.fmt(r.A)}</span>
                <div className="flex h-2.5 justify-end overflow-hidden rounded-l-full bg-muted/40"><div className="h-full rounded-l-full bg-team-a" style={{ width: w(r.A) }} /></div>
                <div className="flex h-2.5 overflow-hidden rounded-r-full bg-muted/40"><div className="h-full rounded-r-full bg-team-b" style={{ width: w(r.B) }} /></div>
                <span className={"font-mono font-bold " + (r.B > r.A ? "text-foreground" : "text-muted-foreground")}>{r.fmt(r.B)}</span>
              </div>
            </div>
          );
        })}
        <Momentum a={a} b={b} />
      </div>
    </section>
  );
}

/** Running wins minus losses over the last 10 series, oldest to newest, one line per team. */
function Momentum({ a, b }: { a: TeamSeriesItem[]; b: TeamSeriesItem[] }) {
  const run = (xs: TeamSeriesItem[]) => { let s = 0; return [0, ...[...xs].reverse().map((x) => (s += x.result === "W" ? 1 : -1))]; };
  const ra = run(a), rb = run(b);
  const n = Math.max(ra.length, rb.length);
  if (n < 3) return null;
  const W = 300, H = 70, P = 6;
  const all = [...ra, ...rb];
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const pts = (r: number[]) => r.map((v, i) => `${(P + (i / (n - 1)) * (W - 2 * P)).toFixed(1)},${(P + (1 - (v - lo) / span) * (H - 2 * P)).toFixed(1)}`).join(" ");
  const zero = P + (1 - (0 - lo) / span) * (H - 2 * P);
  return (
    <figure className="pt-1">
      <figcaption className="text-center text-[10px] uppercase tracking-wide text-muted-foreground">Momento (vitórias − derrotas)</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Momento dos dois times nas últimas séries">
        <line x1={P} x2={W - P} y1={zero} y2={zero} className="stroke-border" strokeDasharray="3 4" />
        <polyline points={pts(ra)} fill="none" strokeWidth={2.5} className="stroke-team-a" strokeLinejoin="round" />
        <polyline points={pts(rb)} fill="none" strokeWidth={2.5} className="stroke-team-b" strokeLinejoin="round" />
      </svg>
    </figure>
  );
}
