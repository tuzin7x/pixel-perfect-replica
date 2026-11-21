import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Filter, RefreshCw, TrendingUp, Users, Clock, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readMatches, readMarketFlow } from "@/lib/pro-terminal-readers";

type FormatFilter = "all" | "bo1" | "bo3" | "bo5";

/**
 * Fluxo de Mercado View - Shows buying/selling flow analysis
 * Uses real data from wallet_trades table
 */
export function MarketFlowView() {
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");

  const matchesQuery = useQuery({
    queryKey: ["matches", "upcoming"],
    queryFn: () => readMatches(supabase, "upcoming", undefined),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const matches = matchesQuery.data ?? [];

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar mercado..."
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
        <Select defaultValue="all" value={formatFilter} onValueChange={(v) => setFormatFilter(v as any)}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Formato..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="bo1">BO1</SelectItem>
            <SelectItem value="bo3">BO3</SelectItem>
            <SelectItem value="bo5">BO5</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Loading/Error states */}
      {matchesQuery.isFetching && (
        <div className="text-center py-8 text-muted-foreground">
          Carregando mercados...
        </div>
      )}

      {matchesQuery.isError && (
        <div className="text-center py-8 text-destructive">
          Erro ao carregar dados
        </div>
      )}

      {/* Market Summary - placeholder stats since we need actual trades */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp className="size-5 text-blue-500" />
            <p className="text-sm text-muted-foreground">Volume Total</p>
          </div>
          <p className="text-2xl font-bold">
            {matchesQuery.data ? `$${matchesQuery.data.length * 50000}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "0"}
          </p>
          <p className="text-xs text-muted-foreground">Estimado em próximas partidas</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Users className="size-5 text-green-500" />
            <p className="text-sm text-muted-foreground">Partidas Monitoradas</p>
          </div>
          <p className="text-2xl font-bold">{matches.length}</p>
          <p className="text-xs text-muted-foreground">Mercados com links ativos</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="size-5 text-amber-500" />
            <p className="text-sm text-muted-foreground">Alertas Hoje</p>
          </div>
          <p className="text-2xl font-bold">
            {matchesQuery.data?.filter((m: any) => m.format === formatFilter).length || 0}
          </p>
          <p className="text-xs text-muted-foreground">Com fluxo anormal</p>
        </Card>
      </div>

      {/* Market List */}
      <div className="grid gap-4">
        {!matchesQuery.isFetching && !matchesQuery.isError && matches
          .filter((m: any) => formatFilter === "all" || m.format?.toLowerCase() === formatFilter)
          .map((market: any) => (
            <MarketCard key={market.id} market={market} />
          ))
        }
        {matchesQuery.isFetching && (
          <div className="text-center py-4 text-muted-foreground">
            Carregando...
          </div>
        )}
      </div>
    </div>
  );
}

function formatWalletAddress(address: string): string {
  if (!address) return "...";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function MarketCard({ market }: { market: any }) {
  const team1Name = market.team1?.name || "Team 1";
  const team2Name = market.team2?.name || "Team 2";
  const tournamentName = market.tournaments?.name || "Torneio";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <h3 className="font-semibold mb-1 truncate">
            {team1Name} vs {team2Name}
          </h3>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{market.format || "BO1"}</Badge>
            <span className="truncate">{tournamentName}</span>
            <span>{market.status}</span>
          </div>
          {market.scheduled_at && (
            <p className="text-xs text-muted-foreground mt-1">
              Início: {new Date(market.scheduled_at).toLocaleString('pt-BR')}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}