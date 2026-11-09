import { useQuery } from "@tanstack/react-query";
import { QueryErrorNotice } from "@/components/query-error";
import { useServerFn } from "@tanstack/react-start";
import { FlaskConical } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getMapOutlook } from "@/lib/map-outlook.functions";
import { liveSeriesWin } from "@/lib/engine/map-model-v2";
import { cn } from "@/lib/utils";

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/** Research display of the map-v2 forecast recorded before kickoff: exact
 * score, chance per map and, while live, the series chance given the current
 * map score. Never a pick and never part of any WinRate. */
export function MapOutlookPanel({ matchId, team1, team2, live, score1, score2 }: {
  matchId: string; team1: string; team2: string; live: boolean; score1: number | null; score2: number | null;
}) {
  const fetch = useServerFn(getMapOutlook);
  const q = useQuery({ queryKey: ["map_outlook_v1", matchId], queryFn: () => fetch({ data: { matchId } }), staleTime: 10 * 60_000 });
  const o = q.data;
  // Research display that only exists when the gate passed: no data = no card; a failed read
  // says so instead of silently hiding it (designer v1).
  if (q.isError) return <QueryErrorNotice what="o modelo de mapas (em teste)" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  if (!o || !o.scores.length) return null;
  const need = o.format === "BO1" ? 1 : o.format === "BO5" ? 3 : 2;
  const probs = Object.values(o.mapProbs);
  const avg = probs.length ? probs.reduce((s, x) => s + x, 0) / probs.length : 0.5;
  const w1 = Math.max(0, score1 ?? 0), w2 = Math.max(0, score2 ?? 0);
  const liveP = live && w1 + w2 > 0 && w1 < need && w2 < need
    ? liveSeriesWin(w1, w2, need, Array.from({ length: 2 * need - 1 - w1 - w2 }, () => avg)) : null;
  const scores = [...o.scores].sort((x, y) => (y.a - y.b) - (x.a - x.b));
  const decider = o.format === "BO3" ? o.scores.filter((s) => s.a + s.b === 3).reduce((t, s) => t + s.p, 0) : null;
  const maps = Object.entries(o.mapProbs).sort((x, y) => Math.abs(y[1] - 0.5) - Math.abs(x[1] - 0.5));
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <FlaskConical className="size-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-bold">Modelo de mapas</h3>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">em teste · não é palpite</span>
      </div>
      {liveP != null && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5 text-sm">
          <span className="text-muted-foreground">Chance agora ({w1}–{w2}): </span>
          <b>{team1} {pct(liveP)}</b> · <b>{team2} {pct(1 - liveP)}</b>
          <p className="mt-0.5 text-[10px] text-muted-foreground">Recalculada pelo placar de mapas, com a força por mapa gravada antes do jogo. Não altera o palpite.</p>
        </div>
      )}
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Placar provável</p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {scores.map((s) => (
            <div key={s.a + "-" + s.b} className={cn("rounded-md border p-2 text-center", s.a > s.b ? "border-success/30" : "border-destructive/25")}>
              <div className="font-mono text-base font-bold">{s.a}–{s.b}</div>
              <div className="text-xs text-muted-foreground">{pct(s.p)}</div>
              <div className="truncate text-[10px] text-muted-foreground">{s.a > s.b ? team1 : team2}</div>
            </div>
          ))}
        </div>
        {decider != null && <p className="mt-1.5 text-[11px] text-muted-foreground">Chance de ir ao 3º mapa: <b className="text-foreground">{pct(decider)}</b></p>}
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Chance por mapa ({team1})</p>
        <div className="space-y-1">
          {maps.map(([m, p]) => (
            <div key={m} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0">{m}</span>
              <div className="relative h-2 flex-1 overflow-hidden rounded bg-destructive/25">
                <div className="absolute inset-y-0 left-0 bg-success/70" style={{ width: `${p * 100}%` }} />
              </div>
              <span className="w-10 text-right font-mono tabular-nums">{pct(p)}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground">
        Gravado antes do jogo ({new Date(o.recordedAt).toLocaleString("pt-BR")}), com resultados por mapa da Liquipedia (CC BY-SA 3.0) até 24h antes. Amostra: {o.mapsTeam1} × {o.mapsTeam2} mapas em 120 dias.
      </p>
    </Card>
  );
}
