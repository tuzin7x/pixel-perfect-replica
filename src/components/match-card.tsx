import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";

export function MatchCard({ match, tz }: { match: MatchRow; tz: string }) {
  const t1 = match.team1?.name ?? "A definir";
  const t2 = match.team2?.name ?? "A definir";
  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      className="group block rounded-lg border bg-surface p-4 transition-colors hover:border-primary/50"
    >
      <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{match.tournament?.name ?? "Torneio não informado"}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {match.status === "live" && <Badge variant="danger">AO VIVO</Badge>}
          {match.format && <Badge variant="muted">{match.format}</Badge>}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 font-display font-semibold">
        <span className="truncate text-team-a">{t1}</span>
        <span className="tabular text-xs text-muted-foreground">
          {match.status === "finished" ? `${match.team1_score ?? "-"} : ${match.team2_score ?? "-"}` : "vs"}
        </span>
        <span className="truncate text-right text-team-b">{t2}</span>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <span className="tabular">{formatDateTime(match.scheduled_at, tz)}</span>
        <span>Fonte: {match.source_id ?? "—"}</span>
      </div>
    </Link>
  );
}
