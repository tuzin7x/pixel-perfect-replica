import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@tanstack/react-router";
import { Search, Filter, RefreshCw, Users, Clock, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readWatchedWallets, readUnresolvedWalletAnomalies } from "@/lib/pro-terminal-readers";

type RoutePath = string;

/**
 * Wallet List View - Shows all tracked wallets
 * Uses real data from the wallet_addresses and wallet_analytics tables
 */
export function WalletListView() {
  const walletsQuery = useQuery({
    queryKey: ["watchedWallets"],
    queryFn: () => readWatchedWallets(supabase),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const anomaliesQuery = useQuery({
    queryKey: ["walletAnomalies", "unresolvedRows"],
    queryFn: () => readUnresolvedWalletAnomalies(supabase),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const wallets = walletsQuery.data ?? [];
  const anomaliesData = anomaliesQuery.data ?? [];

  // Conjunto de wallet_ids com anomalias não resolvidas
  const walletsWithAnomalies = new Set(anomaliesData.map((a) => a.wallet_id));
  const totalTrades = wallets.reduce((sum: number, w: any) => sum + (w.analytics?.total_trades || 0), 0);
  const active24h = wallets.filter((w: any) => w.last_activity_at && new Date(w.last_activity_at) > new Date(Date.now() - 24 * 60 * 60 * 1000)).length;

  // Conta carteiras com anomalias - usa conjunto de wallet_ids das trade_anomalies
  const withAnomaly = wallets.filter((w: any) => walletsWithAnomalies.has(w.id)).length;
  const totalAnomalies = anomaliesData.length;

  // Calcula volume total (soma dos volumes de compra)
  const totalBuyVolume = wallets.reduce((sum: number, w: any) => {
    const vol = parseFloat(w.analytics?.total_buy_volume || "0") || 0;
    return sum + vol;
  }, 0);

  const formattedVolume = totalBuyVolume >= 1000000
    ? `$${(totalBuyVolume / 1000000).toFixed(1)}M`
    : `$${totalBuyVolume.toLocaleString()}`;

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
        <Button variant="outline" size="sm" onClick={() => {
          void walletsQuery.refetch();
          void anomaliesQuery.refetch();
        }}>
          <RefreshCw className="mr-2 size-4" />
          Atualizar
        </Button>
      </div>

      {/* Wallet Stats */}
      <div className="grid gap-4 md:grid-cols-4">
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
          <p className="text-2xl font-bold">{withAnomaly} / {wallets.length}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Users className="size-5 text-purple-500" />
            <p className="text-sm text-muted-foreground">Volume Total</p>
          </div>
          <p className="text-2xl font-bold">{formattedVolume}</p>
        </Card>
      </div>

      {/* Wallet List */}
      {anomaliesQuery.isError && (
        <div role="alert" className="text-destructive">
          Erro ao carregar anomalias das carteiras
        </div>
      )}
      <div className="grid gap-4">
        {walletsQuery.isFetching && (
          <div className="text-center py-8 text-muted-foreground">
            Carregando...
          </div>
        )}
        {walletsQuery.isError && (
          <div className="text-center py-8 text-destructive">
            Erro ao carregar carteiras
          </div>
        )}
        {!walletsQuery.isFetching && !walletsQuery.isError && (wallets?.map((wallet: any) => (
          <WalletCard key={wallet.address} wallet={wallet} hasAnomaly={walletsWithAnomalies.has(wallet.id)} />
        )) ?? [])}
      </div>
    </div>
  );
}

function formatWalletAddress(address: string): string {
  if (!address) return "...";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function WalletCard({ wallet, hasAnomaly }: { wallet: any; hasAnomaly: boolean }) {
  const stats = wallet.analytics || {};

  // Tratamento para dados ausentes
  const pnl = stats?.realized_pnl != null ? parseFloat(stats.realized_pnl) : null;
  const pnlFormatted = pnl === null ? "—" : pnl >= 0 ? `+$${pnl.toLocaleString()}` : `-$${Math.abs(pnl).toLocaleString()}`;
  const pnlColor = pnl === null ? "text-muted-foreground" : pnl >= 0 ? "text-success" : "text-destructive";
  const winRate = stats?.win_rate != null ? `${(stats.win_rate * 100).toFixed(0)}%` : "—";
  const sharpe = stats?.sharpe_ratio != null ? stats.sharpe_ratio.toFixed(2) : "—";
  const volume = stats?.total_buy_volume ? `$${(parseFloat(stats.total_buy_volume) / 1000).toFixed(0)}K` : "—";
  const trades = stats?.total_trades || 0;

  return (
    <a href={`/pro-terminal/wallets/${wallet.address}`} className="block">
      <Card className="p-4 hover:bg-muted/30 transition-colors">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
                {wallet.address}
              </span>
              <Badge variant={wallet.source === "manual" ? "default" : "secondary"} className="text-xs">
                {wallet.source === "manual" ? "Manual" : wallet.source === "discovered" ? "Descoberta" : "Auto"}
              </Badge>
              {wallet.is_watched && (
                <Badge variant="outline" className="text-xs">Acompanhando</Badge>
              )}
              {hasAnomaly && (
                <Badge variant="destructive" className="text-xs">Anomalia</Badge>
              )}
            </div>
            <div className="text-sm text-muted-foreground mb-2">
              Última atividade: {wallet.last_activity_at ? new Date(wallet.last_activity_at).toLocaleString('pt-BR') : "N/A"}
            </div>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>{trades} trades</span>
              <span>Volume: {volume}</span>
              <span>Win Rate: {winRate}</span>
              <span>Sharpe: {sharpe}</span>
            </div>
          </div>
          <div className="text-right">
            <div className={`font-bold text-lg ${pnlColor} mb-1`}>
              {pnlFormatted}
            </div>
            <Badge variant="outline" className="text-xs">P&L Realizado</Badge>
          </div>
        </div>
      </Card>
    </a>
  );
}