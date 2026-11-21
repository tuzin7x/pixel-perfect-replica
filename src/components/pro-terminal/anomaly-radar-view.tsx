import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Filter, RefreshCw, AlertCircle, TrendingUp, Users, Clock } from "lucide-react";

/**
 * Anomaly Radar View - Rankings by anomaly intensity
 */
export function AnomalyRadarView() {
  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar partida, equipe ou mercado..."
              className="pl-10 w-80"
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
          <Select defaultValue="all">
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Classificar por..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Melhor Score</SelectItem>
              <SelectItem value="volume">Maior Volume</SelectItem>
              <SelectItem value="wallets">Mais Carteiras</SelectItem>
              <SelectItem value="time">Mais Recentes</SelectItem>
            </SelectContent>
          </Select>
          <Badge variant="outline" className="text-xs">
            24 partidas monitoradas
          </Badge>
        </div>
      </div>

      {/* Anomaly Ranking */}
      <div className="grid gap-4">
        {anomalyMatches.map((match, index) => (
          <AnomalyMatchCard key={match.id} match={match} rank={index + 1} />
        ))}
      </div>

      {anomalyMatches.length > 10 && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm">
            Ver mais 10 partidas
          </Button>
        </div>
      )}
    </div>
  );
}

const anomalyMatches = [
  {
    id: "1",
    rank: 1,
    match: "FaZe Clan vs. G2 Esports",
    tournament: "IEM Katowice 2026",
    score: 92,
    wallets: 4,
    volume: "$125,000",
    status: "live" as const,
    lastUpdate: "5 min ago",
  },
  {
    id: "2",
    rank: 2,
    match: "Vitality vs. Heroic",
    tournament: "BLAST Premier",
    score: 87,
    wallets: 3,
    volume: "$89,000",
    status: "finished" as const,
    lastUpdate: "12 min ago",
  },
  {
    id: "3",
    rank: 3,
    match: "Team Liquid vs. Navi",
    tournament: "ESL Pro League",
    score: 78,
    wallets: 2,
    volume: "$45,000",
    status: "upcoming" as const,
    lastUpdate: "20 min ago",
  },
  {
    id: "4",
    rank: 4,
    match: "Cloud9 vs. Fnatic",
    tournament: "ELEAGUE",
    score: 65,
    wallets: 1,
    volume: "$22,000",
    status: "upcoming" as const,
    lastUpdate: "1h ago",
  },
];

interface AnomalyMatchCardProps {
  match: typeof anomalyMatches[0];
  rank: number;
}

function AnomalyMatchCard({ match, rank }: AnomalyMatchCardProps) {
  const scoreColor = match.score >= 85 ? "text-red-500" : match.score >= 70 ? "text-amber-500" : "text-green-500";
  const badgeVariant = match.score >= 85 ? "destructive" : match.score >= 70 ? "warning" : "default";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
              #{rank}
            </span>
            <h3 className="font-semibold">
              {match.match}
            </h3>
            {match.status === "live" && (
              <AlertCircle className="size-3 text-destructive" />
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{match.tournament}</Badge>
            <Badge variant={badgeVariant as any} className="text-xs">
              Score: {match.score}
            </Badge>
            <span className="flex items-center gap-1">
              <Users className="size-3" />
              {match.wallets} carteiras
            </span>
            <span className="flex items-center gap-1">
              <TrendingUp className="size-3" />
              {match.volume}
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className={`text-xl font-bold ${scoreColor} mb-1`}>
            {match.score}/100
          </div>
          <Badge variant="outline" className="text-xs">
            {match.status === "live" ? "AO VIVO" : match.status}
          </Badge>
        </div>
      </div>
    </Card>
  );
}