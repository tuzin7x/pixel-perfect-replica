import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Filter, RefreshCw, Users, Clock, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readWatchedWallets } from "@/lib/pro-terminal-readers";

/**
 * Wallet List View - Shows all tracked wallets
 * Uses real data from the wallet_addresses and wallet_analytics tables
 */
export function WalletListView() {
  const query = useQuery({
    queryKey: ["watchedWallets"],
    queryFn: () => readWatchedWallets(supabase),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const mockWallets = [
    {
      address: "0x7a250d56e12cdef...",
      label: "Big Money",
      source: "manual" as const,
      trades: 142,
      volume: "$1.2M",
      pnl: "+$85,500",
      winRate: "78%",
      anomalyScore: null,
      lastActivity: "2 min ago"
    },
    // ... mais dados mockados
  ];

  const wallets = (query.data as any[]) ?? mockWallets;
  const totalTrades = wallets.reduce((sum, w) => sum + (w.trades || 0), 0);
  const active24h = wallets.filter(w => w.last_activity_at && new Date(w.last_activity_at) > new Date(Date.now() - 24 * 60 * 60 * 1000)).length;
  const withAnomaly = wallets.filter(w =>
    (w.trade_anomalies?.some((a: any) => !a.resolved) ?? false) ||
    (w.anomaly_score && w.anomaly_score > 70)
  ).length;

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex items-center gap-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Buscar carteira..."
            className="pl-10 w-64"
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

      {/* Wallet Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Users className="size-5 text-blue-500" />
            <p className="text-sm text-muted-foreground">Total de Carteiras</p>
          </div>
          <p className="text-2xl font-bold">{wallets.length}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="size-5 text-green-500" />
            <p className="text-sm text-muted-foreground">Ativas (24h)</p>
          </div>
          <p className="text-2xl font-bold">{active24h}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="size-5 text-amber-500" />
            <p className="text-sm text-muted-foreground">Com Anomalia</p>
          </div>
          <p className="text-2xl font-bold">{withAnomaly}</p>
        </Card>
      </div>

      {/* Wallet List */}
      <div className="grid gap-4">
        {query.isFetching && (
          <div className="text-center py-8 text-muted-foreground">
            Carregando...
          </div>
        )}
        {query.isError && (
          <div className="text-center py-8 text-destructive">
            Erro ao carregar carteiras
          </div>
        )}
        {(query.data as any[])?.map((wallet: any) => (
          <WalletCard key={wallet.address} wallet={wallet} />
        ))}
      </div>
    </div>
  );
}