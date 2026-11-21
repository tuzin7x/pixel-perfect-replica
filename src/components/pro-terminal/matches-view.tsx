import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Filter, RefreshCw, Radio, CircleCheck, Clock } from "lucide-react";

/**
 * Matches View - Shows CS2 matches linked to Polymarket
 */
export function MatchesView() {
  const [viewMode, setViewMode] = useState<"all" | "live" | "upcoming" | "closed">("live");

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar partida, equipe ou mercado..."
              className="pl-10 w-64"
            />
          </div>
          <Button variant="outline" size="sm">
            <Filter className="mr-2 size-4" />
            Filtros
          </Button>
          <Button variant="outline" size="sm">
            <RefreshCw className="mr-2 size-4" />
            Atualizar
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1">
            <Button variant={viewMode === "all" ? "default" : "outline"} size="sm" onClick={() => setViewMode("all")}>
              Todos
            </Button>
            <Button variant={viewMode === "live" ? "default" : "outline"} size="sm" onClick={() => setViewMode("live")}>
              <Radio className="mr-2 size-4" />
              Ao Vivo
            </Button>
            <Button variant={viewMode === "upcoming" ? "default" : "outline"} size="sm" onClick={() => setViewMode("upcoming")}>
              Próximas
            </Button>
            <Button variant={viewMode === "closed" ? "default" : "outline"} size="sm" onClick={() => setViewMode("closed")}>
              <CircleCheck className="mr-2 size-4" />
              Encerradas
            </Button>
          </div>
        </div>
      </div>

      {/* Matches List */}
      <div id="matches-list" className="grid gap-4">
        {/* Mock data - replace with real data from queries */}
        {mockMatches.map((match) => (
          <MatchCard key={match.id} match={match} />
        ))}
      </div>

      {mockMatches.length > 10 && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm">
            Ver mais partidas
          </Button>
        </div>
      )}
    </div>
  );
}

const mockMatches = [
  {
    id: "1",
    team1: "FaZe Clan",
    team2: "G2 Esports",
    tournament: "IEM Katowice 2026",
    format: "BO3",
    startTime: "2026-11-21T18:00:00Z",
    status: "live" as const,
    score: "2 - 0",
    market: "Yes",
    odds: "1.85",
    volume: "$42,500",
    wallets: 18,
    anomalyScore: 92,
    liveTime: "45min"
  },
  {
    id: "2",
    team1: "Vitality",
    team2: "Heroic",
    tournament: "BLAST Premier",
    format: "BO3",
    startTime: "2026-11-21T16:00:00Z",
    status: "finished" as const,
    score: "2 - 1",
    market: "No",
    odds: "2.10",
    volume: "$28,300",
    wallets: 12,
    anomalyScore: 45,
    result: "Vitality venceu"
  },
  {
    id: "3",
    team1: "Team Liquid",
    team2: "Natus Vincere",
    tournament: "ESL Pro League",
    format: "BO5",
    startTime: "2026-11-22T19:00:00Z",
    status: "upcoming" as const,
    market: "Live",
    odds: "1.75",
    volume: "$15,200",
    wallets: 8,
    anomalyScore: null
  },
];

interface MatchCardProps {
  match: typeof mockMatches[0];
}

function MatchCard({ match }: MatchCardProps) {
  const statusColor = {
    live: "bg-red-500",
    upcoming: "bg-blue-500",
    finished: "bg-green-500",
    cancelled: "bg-gray-500",
  }[match.status];

  const icon = {
    live: <Radio className="size-4" />,
    upcoming: <Clock className="size-4" />,
    finished: <CircleCheck className="size-4" />,
    cancelled: <Clock className="size-4" />,
  }[match.status];

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <Badge variant="outline" className="text-xs">{match.format}</Badge>
            <span className="text-xs text-muted-foreground">{match.tournament}</span>
            {match.anomalyScore && match.anomalyScore > 70 && (
              <Badge variant="destructive" className="text-xs">
                Anomaly: {match.anomalyScore}
              </Badge>
            )}
          </div>
          <div className="flex items-baseline gap-3 mb-2">
            <span className="font-semibold">{match.team1}</span>
            <span className="text-muted-foreground">{match.team2}</span>
          </div>
          {match.status === "live" && (
            <div className="flex items-baseline gap-2 mb-2">
              <span className="font-bold text-lg">{match.score}</span>
              <span className="text-xs text-muted-foreground">({match.liveTime})</span>
            </div>
          )}
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span>Odds: {match.odds}</span>
            <span>Volume: {match.volume}</span>
            <span>Carteiras: {match.wallets}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-surface">
            <div className={`size-2 rounded-full ${statusColor}`} />
            <span className="text-xs font-medium capitalize">{match.status}</span>
          </div>
          {icon}
        </div>
      </div>
    </Card>
  );
}