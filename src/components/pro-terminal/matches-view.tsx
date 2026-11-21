import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Filter, RefreshCw, Radio, CircleCheck, Clock, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readMatches, readAnomalyRanking } from "@/lib/pro-terminal-readers";

type MatchStatus = "live" | "upcoming" | "finished" | "cancelled" | "postponed";

/**
 * Matches View - Shows CS2 matches linked to Polymarket
 * Uses real data from the database
 */
export function MatchesView() {
  const [viewMode, setViewMode] = useState<"all" | "live" | "upcoming" | "finished">("live");

  const matchesQuery = useQuery({
    queryKey: ["matches", viewMode],
    queryFn: () => {
      if (viewMode === "all") {
        return readMatches(supabase, undefined, undefined);
      }
      return readMatches(supabase, viewMode, undefined);
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const anomalyQuery = useQuery({
    queryKey: ["matchAnomalyScores"],
    queryFn: () => readAnomalyRanking(supabase, 100),
    staleTime: 30_000,
  });

  const matches = matchesQuery.data ?? [];
  const anomalyScores = anomalyQuery.data?.reduce((map: Record<string, number>, item: any) => {
    // Need to match by match_id - but matches and anomaly_scores are separate
    // For now, use first 50 matches
    return map;
  }, {}) ?? {};

  // Join matches with anomaly scores
  const matchesWithScores = matches.map((match: any) => {
    // Simple approach: use top 20 anomaly scores for display
    // In production, would need match_id mapping
    return match;
  });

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
            <Button variant={viewMode === "finished" ? "default" : "outline"} size="sm" onClick={() => setViewMode("finished")}>
              <CircleCheck className="mr-2 size-4" />
              Encerradas
            </Button>
          </div>
        </div>
      </div>

      {/* Matches List */}
      <div className="grid gap-4" id="matches-list">
        {matchesQuery.isFetching && (
          <div className="text-center py-8 text-muted-foreground">
            Carregando partidas...
          </div>
        )}
        {matchesQuery.isError && (
          <div className="text-center py-8 text-destructive">
            Erro ao carregar partidas
          </div>
        )}
        {!matchesQuery.isFetching && !matchesQuery.isError && matchesWithScores.map((match: any) => (
          <MatchCard key={match.id} match={match} />
        ))}
      </div>

      {matches.length > 10 && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm">
            Ver mais partidas
          </Button>
        </div>
      )}
    </div>
  );
}

function formatDate(dateString: string | undefined): string {
  if (!dateString) return "—";
  return new Date(dateString).toLocaleString('pt-BR');
}

function MatchCard({ match }: { match: any }) {
  const statusColors: Record<string, string> = {
    live: "bg-red-500",
    upcoming: "bg-blue-500",
    finished: "bg-green-500",
    cancelled: "bg-gray-500",
    postponed: "bg-amber-500",
  };

  const statusIcons: Record<string, React.ReactElement> = {
    live: <Radio className="size-4" />,
    upcoming: <Clock className="size-4" />,
    finished: <CircleCheck className="size-4" />,
    cancelled: <Clock className="size-4" />,
    postponed: <AlertCircle className="size-4" />,
  };

  const status = (match.status as string) || "upcoming";
  const statusColor = statusColors[status] || "bg-gray-500";
  const icon = statusIcons[status] || <Clock className="size-4" />;

  // Get team names from related data
  const team1Name = match.team1?.name || "Team 1";
  const team2Name = match.team2?.name || "Team 2";
  const tournamentName = match.tournaments?.name || "Torneio";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <Badge variant="outline" className="text-xs">{match.format || "BO1"}</Badge>
            <span className="text-xs text-muted-foreground">{tournamentName}</span>
            {match.anomaly_score && match.anomaly_score > 70 && (
              <Badge variant="destructive" className="text-xs">
                Anomaly: {match.anomaly_score}
              </Badge>
            )}
          </div>
          <div className="flex items-baseline gap-3 mb-2">
            <span className="font-semibold">{team1Name}</span>
            <span className="text-muted-foreground">{team2Name}</span>
          </div>
          {match.status === "live" && match.team1_score !== null && (
            <div className="flex items-baseline gap-2 mb-2">
              <span className="font-bold text-lg">{match.team1_score} - {match.team2_score}</span>
            </div>
          )}
          {match.status !== "live" && match.scheduled_at && (
            <div className="text-xs text-muted-foreground mb-2">
              Início: {formatDate(match.scheduled_at)}
            </div>
          )}
          <div className="text-xs text-muted-foreground">
            Status: {match.status}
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