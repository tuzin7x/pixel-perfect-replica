import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { formatDateTime, formatPct } from "@/lib/format";
import type { HistoricGame } from "@/components/match-live-team-history";

export function Placeholder({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-background/25 px-3 py-4 text-center">
      <Info className="size-5 text-muted-foreground" />
      <p className="text-sm font-semibold">{title}</p>
      <p className="max-w-xs text-xs leading-5 text-muted-foreground">{detail}</p>
    </div>
  );
}

export function MapPool({ mapIds, rows, team1Id, team2Id, compact = false }: {
  mapIds: (string | null)[];
  rows: { team_id: string; map_id: string | null; maps_played: number | null; wins: number | null; map?: { display_name: string } | null }[];
  team1Id: string | null;
  team2Id: string | null;
  compact?: boolean;
}) {
  if (!mapIds.length) return <p className="text-xs text-muted-foreground">Estatísticas por mapa ainda não fornecidas pela fonte.</p>;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-b pb-2 text-[10px] uppercase tracking-wide text-muted-foreground">
        <span>Mapa</span><span>Equipe 1</span><span>Equipe 2</span>
      </div>
      {mapIds.slice(0, compact ? 5 : 7).map((mapId) => {
        const first = rows.find((r) => r.map_id === mapId && r.team_id === team1Id);
        const second = rows.find((r) => r.map_id === mapId && r.team_id === team2Id);
        const rate = (row: typeof first) =>
          row && row.wins != null && row.maps_played ? formatPct(row.wins / row.maps_played, 0) : "—";
        return (
          <div key={mapId || "unknown"} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md bg-muted/15 px-3 py-2 text-xs">
            <span className="truncate font-medium">{first?.map?.display_name ?? second?.map?.display_name ?? mapId}</span>
            <span className="min-w-12 text-right font-semibold tabular-nums text-team-a">{rate(first)}</span>
            <span className="min-w-12 text-right font-semibold tabular-nums text-team-b">{rate(second)}</span>
          </div>
        );
      })}
      <p className="text-[11px] text-muted-foreground">Taxa de vitória histórica em cada mapa, quando cadastrada. Não é previsão.</p>
    </div>
  );
}

export function HeadToHead({ matches, tz }: { matches: HistoricGame[]; tz: string }) {
  if (!matches.length) {
    return <Placeholder title="Sem confrontos diretos registrados"
      detail="Nenhum confronto confirmado apareceu nos resultados consultados. A PandaScore gratuita não fornece detalhes de mapas e vetos." />;
  }
  return (
    <div className="space-y-2">
      {matches.map((m) => (
        <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-lg border p-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{m.team1?.name ?? "Equipe 1"} vs {m.team2?.name ?? "Equipe 2"}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(m.scheduled_at, tz)}</p>
          </div>
          <span className="self-center text-sm font-bold tabular-nums">
            {m.team1_score != null && m.team2_score != null
              ? String(m.team1_score) + " : " + String(m.team2_score) : "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

export function SummaryCell({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 rounded-md bg-muted/20 px-2.5 py-2">
    <p className="text-[10px] text-muted-foreground">{label}</p>
    <p className="truncate text-xs font-semibold">{value}</p>
  </div>;
}
