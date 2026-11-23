import { useMemo, useState } from "react";
import type { MatchRow } from "@/lib/queries";
import { teamSeriesHistory, recordOf } from "@/lib/engine/team-history";
import { formatDateTime } from "@/lib/format";

type Match = MatchRow;
export type HistoricGame = Pick<Match, "id" | "scheduled_at" | "team1_id" | "team2_id" | "team1_score" | "team2_score"> & {
  team1?: { name: string; logo_url?: string | null } | null;
  team2?: { name: string; logo_url?: string | null } | null;
  source_url?: string | null;
  format?: string | null;
  tournament?: { name: string } | null;
};

export function TeamHistory({ label, teamId, games, before, tz, compact = false }: {
  label: string; teamId: string | null; games: HistoricGame[]; before: string | null; tz: string; compact?: boolean;
}) {
  const [showTen, setShowTen] = useState(false);
  const all = useMemo(() => teamSeriesHistory(games, teamId, before, 10), [games, teamId, before]);
  const items = showTen ? all : all.slice(0, 5);
  const rec = recordOf(all.slice(0, 5));
  return (
    <div className="space-y-1.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-xs font-semibold" title={label}>{label}</span>
        {all.length ? (
          <div className="flex shrink-0 items-center gap-1" role="list" aria-label={"Últimas séries de " + label}>
            {all.slice(0, 5).map((r) => {
              const text = (r.result === "W" ? "Vitória sobre " : "Derrota para ") + (r.opponentName ?? "adversário não registrado") +
                " · " + r.scoreFor + "-" + r.scoreAgainst + (r.format ? " · " + r.format : "") +
                (r.tournament ? " · " + r.tournament : "") + " · " + formatDateTime(r.scheduledAt, tz);
              return <span key={r.id} role="listitem" tabIndex={0} title={text} aria-label={text}
                className={"flex size-6 cursor-help items-center justify-center rounded-full text-[10px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary " +
                  (r.result === "W" ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive")}>
                {r.result === "W" ? "V" : "D"}</span>;
            })}
            <span className="ml-1 text-[10px] tabular-nums text-muted-foreground">{rec.wins}V-{rec.losses}D</span>
          </div>
        ) : <span className="text-[11px] text-muted-foreground">Sem séries encerradas registradas</span>}
      </div>
      {!compact && items.length > 0 && <ul className="space-y-1">
        {items.map((r) => (
          <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md bg-muted/15 px-2 py-1.5 text-[11px]">
            <span className={"w-14 font-semibold " + (r.result === "W" ? "text-success" : "text-destructive")}>
              {r.result === "W" ? "Vitória" : "Derrota"}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {r.opponentName ? (r.result === "W" ? "Ganhou de " : "Perdeu para ") + r.opponentName : "Adversário não registrado"}
              </span>
              <span className="block truncate text-[10px] text-muted-foreground">
                {formatDateTime(r.scheduledAt, tz)}{r.tournament ? " · " + r.tournament : ""}
              </span>
            </span>
            <span className="text-right font-mono font-bold tabular-nums">
              {r.scoreFor}-{r.scoreAgainst}<span className="ml-1 font-sans text-[9px] font-normal text-muted-foreground">{r.format ?? ""}</span>
            </span>
          </li>
        ))}
      </ul>}
      {!compact && all.length > 5 && <button type="button" onClick={() => setShowTen((v) => !v)}
        className="inline-flex min-h-11 items-center text-[11px] font-semibold text-primary hover:underline sm:min-h-0">
        {showTen ? "Mostrar 5 últimas" : "Ver últimas " + all.length}
      </button>}
    </div>
  );
}

