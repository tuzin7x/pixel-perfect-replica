import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Filter, RefreshCw, AlertCircle, TrendingUp, Users, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readAnomalyRanking } from "@/lib/pro-terminal-readers";

/**
 * Radar de Anomalias View - Rankings by anomaly intensity
 * Uses real data from match_anomaly_scores table
 */
export function AnomalyRadarView() {
  const query = useQuery({
    queryKey: ["anomalyRanking"],
    queryFn: () => readAnomalyRanking(supabase, 20),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const anomalyMatches = query.data ?? [];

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
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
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
              <SelectItem value="all">Maior Pontuação</SelectItem>
              <SelectItem value="volume">Maior Volume</SelectItem>
              <SelectItem value="wallets">Mais Carteiras</SelectItem>
              <SelectItem value="time">Mais Recentes</SelectItem>
            </SelectContent>
          </Select>
          {query.data && (
            <Badge variant="outline" className="text-xs">
              {query.data.length} partidas monitoradas
            </Badge>
          )}
        </div>
      </div>

      {/* Loading/Error states */}
      {query.isFetching && (
        <div className="text-center py-8 text-muted-foreground">
          Carregando anomalias...
        </div>
      )}

      {query.isError && (
        <div className="text-center py-8 text-destructive">
          Erro ao carregar dados de anomalia
        </div>
      )}

      {/* Anomaly Ranking */}
      <div className="grid gap-4">
        {!query.isFetching && !query.isError && anomalyMatches.map((match: any, index: number) => (
          <AnomalyMatchCard key={match.match_id || index} match={match} rank={index + 1} />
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

interface AnomalyMatchCardProps {
  match: any;
  rank: number;
}

function AnomalyMatchCard({ match, rank }: AnomalyMatchCardProps) {
  const score = match.score || 0;
  const scoreColor = score >= 85 ? "text-red-500" : score >= 70 ? "text-amber-500" : "text-green-500";
  const badgeVariant = score >= 85 ? "destructive" : score >= 70 ? "warning" : "default";

  // Format anomaly types as tags
  const anomalyTypes = (match.anomaly_types || []);
  const walletCount = match.wallet_count || 0;
  const tradeCount = match.trade_count || 0;
  const dataQuality = match.data_quality ? (match.data_quality * 100).toFixed(0) : "—";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
              #{rank}
            </span>
            <h3 className="font-semibold truncate">
              {match.match || `Match ${rank}`}
            </h3>
            {score >= 85 && (
              <AlertCircle className="size-3 text-destructive" />
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
            {anomalyTypes.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {anomalyTypes.slice(0, 3).map((type: string, idx: number) => (
                  <Badge key={idx} variant="outline" className="text-xs">
                    {type.replace(/_/g, ' ')}
                  </Badge>
                ))}
                {anomalyTypes.length > 3 && (
                  <Badge variant="outline" className="text-xs">
                    +{anomalyTypes.length - 3}
                  </Badge>
                )}
              </div>
            )}
            <span className="flex items-center gap-1">
              <Users className="size-3" />
              {walletCount} carteiras
            </span>
            <span className="flex items-center gap-1">
              <AlertCircle className="size-3" />
              {tradeCount} trades
            </span>
            <span className="flex items-center gap-1">
              <TrendingUp className="size-3" />
              Qualidade: {dataQuality}%
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className={`text-xl font-bold ${scoreColor} mb-1`}>
            {score}/100
          </div>
          <div className="text-xs text-muted-foreground">
            {score >= 85 ? "Crítico" : score >= 70 ? "Atenção" : "Normal"}
          </div>
        </div>
      </div>
    </Card>
  );
}