import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BarChart3,
  Users,
  Clock,
  AlertCircle,
  TrendingUp,
  History,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readWalletDetail } from "@/lib/pro-terminal-readers";

interface WalletProfileViewProps {
  address: string;
}

/**
 * Wallet Profile View - Detailed analytics for a wallet
 * Uses real data from the database
 */
export function WalletProfileView({ address }: WalletProfileViewProps) {
  const query = useQuery({
    queryKey: ["walletDetail", address],
    queryFn: () => readWalletDetail(supabase, address),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const loaded = query.data ?? { wallet: null, trades: [], openPositions: [] };
  const wallet = loaded.wallet;
  const trades = loaded.trades;
  const openPositions = loaded.openPositions;

  if (query.isLoading) {
    return (
      <div className="space-y-6">
        <div className="text-center py-8">
          <p className="text-muted-foreground">Carregando dados da carteira...</p>
        </div>
      </div>
    );
  }

  if (query.isError || !wallet) {
    return (
      <div className="space-y-6">
        <Card className="p-4">
          <p className="text-destructive">Erro ao carregar dados da carteira {address}</p>
        </Card>
      </div>
    );
  }

  const analytics = (wallet as any).analytics || {};
  const analyticsTyped = analytics as {
    realized_pnl?: string;
    win_rate?: number;
    sharpe_ratio?: number;
    max_drawdown?: string;
    total_buy_volume?: string;
    total_trades?: number;
    total_buys?: number;
    total_sells?: number;
  };
  const pnl = analyticsTyped?.realized_pnl == null ? null : parseFloat(analyticsTyped.realized_pnl);
  const pnlFormatted = pnl === null ? "—" : pnl >= 0 ? `+$${pnl.toLocaleString()}` : `-$${Math.abs(pnl).toLocaleString()}`;
  const pnlColor = pnl === null ? "text-muted-foreground" : pnl >= 0 ? "text-success" : "text-destructive";
  const winRate = analyticsTyped?.win_rate ? `${(analyticsTyped.win_rate * 100).toFixed(0)}%` : "—";
  const sharpe = analyticsTyped?.sharpe_ratio ? analyticsTyped.sharpe_ratio.toFixed(2) : "—";
  const maxDrawdown = analyticsTyped?.max_drawdown ? `${(parseFloat(analyticsTyped.max_drawdown) * 100).toFixed(1)}%` : "—";
  const volume = analyticsTyped?.total_buy_volume ? `$${(parseFloat(analyticsTyped.total_buy_volume) / 1000).toFixed(0)}K` : "—";

  return (
    <div className="space-y-6">
      {/* Wallet Header */}
      <Card className="p-4">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h2 className="text-xl font-bold mb-1">
              {wallet.alias || "Carteira"}
            </h2>
            <div className="flex items-center gap-2 mb-2">
              <Badge variant={wallet.source === "manual" ? "default" : "secondary"} className="text-xs">
                {wallet.source === "manual" ? "Manual" : wallet.source === "discovered" ? "Descoberta em mercado CS2" : "Auto-descoberto"}
              </Badge>
              <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
                {wallet.address}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              Primeira atividade: {wallet.first_observed_at ? new Date(wallet.first_observed_at).toLocaleString('pt-BR') : "N/A"} | Última: {wallet.last_activity_at ? new Date(wallet.last_activity_at).toLocaleString('pt-BR') : "N/A"}
            </div>
          </div>
          <div className="text-right">
            <div className={`text-2xl font-bold ${pnlColor} mb-1`}>
              {pnlFormatted}
            </div>
            <Badge variant="outline" className="text-xs">P&L Realizado</Badge>
          </div>
        </div>
      </Card>

      {/* Stats Summary */}
      <div className="grid gap-4 md:grid-cols-4">
        <StatCard title="Trades" value={String(analyticsTyped?.total_trades || 0)} change={`Buy: ${analyticsTyped?.total_buys || 0}, Sell: ${analyticsTyped?.total_sells || 0}`} />
        <StatCard title="Volume" value={volume} change="Total buys (24h)" />
        <StatCard title="Win Rate" value={winRate} change="Baseado em trades fechados" />
        <StatCard title="Sharpe" value={sharpe} change="Risco-ajustado" />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="trades" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="trades">
            <History className="mr-2 size-4" />
            Trades
          </TabsTrigger>
          <TabsTrigger value="positions">
            <TrendingUp className="mr-2 size-4" />
            Posições
          </TabsTrigger>
          <TabsTrigger value="markets">
            <Users className="mr-2 size-4" />
            Mercados
          </TabsTrigger>
          <TabsTrigger value="analysis">
            <BarChart3 className="mr-2 size-4" />
            Análise
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trades" className="mt-4">
          <TradesTab trades={trades} />
        </TabsContent>

        <TabsContent value="positions" className="mt-4">
          <PositionsTab positions={openPositions} />
        </TabsContent>

        <TabsContent value="markets" className="mt-4">
          <MarketsTab trades={trades} />
        </TabsContent>

        <TabsContent value="analysis" className="mt-4">
          <AnalysisTab wallet={wallet} analytics={analytics} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ title, value, change }: { title: string; value: string; change?: string }) {
  return (
    <Card className="p-4">
      <div>
        <p className="text-xs text-muted-foreground">{title}</p>
      </div>
      <div className="flex items-baseline gap-2">
        <p className="text-2xl font-bold">{value}</p>
        {change && <p className="text-xs text-muted-foreground">{change}</p>}
      </div>
    </Card>
  );
}

function TradesTab({ trades }: { trades: any[] }) {
  if (trades.length === 0) {
    return (
      <Card className="p-4">
        <p className="text-muted-foreground">Nenhum trade registrado para esta carteira.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {trades.map((trade: any) => (
        <Card key={trade.id} className="p-3">
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant={trade.side === "BUY" ? "default" : "destructive"}>
                  {trade.side}
                </Badge>
                <span className="font-mono text-xs">
                  {trade.outcome} @ {trade.price}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Valor: {trade.value_usd ? `$${parseFloat(trade.value_usd).toLocaleString()}` : "N/A"} | {trade.timestamp ? new Date(trade.timestamp).toLocaleString('pt-BR') : "N/A"}
              </p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function PositionsTab({ positions }: { positions: any[] }) {
  if (positions.length === 0) {
    return (
      <Card className="p-4">
        <p className="text-muted-foreground">Nenhuma posição aberta.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {positions.map((position: any) => (
        <Card key={position.id} className="p-3">
          <div className="flex items-start justify-between">
            <div>
              <h4 className="font-medium">{position.outcome}</h4>
              <p className="text-xs text-muted-foreground">
                Tamanho: {position.size} @ {position.avg_price}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold">
                {position.unrealized_pnl != null ? `$${parseFloat(position.unrealized_pnl).toLocaleString()}` : "—"}
              </p>
              <p className="text-xs text-muted-foreground">P&L Não Realizado</p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function MarketsTab({ trades }: { trades: any[] }) {
  // Agrupa trades por market (condition_id)
  const marketMap = new Map<string, { conditionId: string; trades: any[]; totalVolume: number }>();

  trades.forEach((trade: any) => {
    const cid = trade.condition_id;
    if (!cid) return;
    if (!marketMap.has(cid)) {
      marketMap.set(cid, { conditionId: cid, trades: [], totalVolume: 0 });
    }
    const m = marketMap.get(cid)!;
    m.trades.push(trade);
    m.totalVolume += parseFloat(trade.value_usd || "0");
  });

  if (marketMap.size === 0) {
    return (
      <Card className="p-4">
        <p className="text-muted-foreground">Nenhum mercado negociado.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {Array.from(marketMap.values()).slice(0, 10).map((market) => (
        <Card key={market.conditionId} className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">
                Condition: {market.conditionId.slice(0, 16)}...
              </p>
              <p className="text-xs text-muted-foreground">
                {market.trades.length} trades | Volume: ${market.totalVolume.toLocaleString()}
              </p>
            </div>
            <Badge variant="outline" className="text-xs">
              {market.conditionId.slice(0, 8)}...
            </Badge>
          </div>
        </Card>
      ))}
    </div>
  );
}

function AnalysisTab({ wallet, analytics }: { wallet: any; analytics: any }) {
  // Sem dado medido = "—", nunca 0 (R10).
  const pnl = analytics?.realized_pnl == null ? null : parseFloat(analytics.realized_pnl);
  const winRate = analytics?.win_rate == null ? null : analytics.win_rate * 100;
  const buyVolume = analytics?.total_buy_volume == null ? null : parseFloat(analytics.total_buy_volume);
  const pnlBar = pnl !== null && buyVolume ? Math.min(Math.abs((pnl / buyVolume) * 100), 100) : 0;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Análise Financeira</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground mb-2">Retorno Sobre o Investimento (ROI)</p>
            <div className={`text-3xl font-bold ${pnl === null ? "text-muted-foreground" : pnl >= 0 ? "text-success" : "text-destructive"} mb-2`}>
              {pnl === null ? "—" : `${pnl >= 0 ? "+" : ""}${pnl.toLocaleString()}`}
            </div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${pnl !== null && pnl < 0 ? "bg-destructive" : "bg-success"}`}
                style={{ width: `${pnlBar}%` }}
              />
            </div>
          </div>
          <div>
            <p className="text-sm text-muted-foreground mb-2">Taxa de Acerto</p>
            <div className="text-3xl font-bold mb-2">
              {winRate === null ? "—" : `${winRate.toFixed(0)}%`}
            </div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full"
                style={{ width: `${winRate ?? 0}%` }}
              />
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold mb-3">Métricas de Risco</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Índice de Sharpe</p>
            <p className="text-xl font-bold">{analytics?.sharpe_ratio || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Queda Máxima (drawdown)</p>
            <p className="text-xl font-bold">{analytics?.max_drawdown == null ? "—" : `${(parseFloat(analytics.max_drawdown) * 100).toFixed(1)}%`}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total de Operações</p>
            <p className="text-xl font-bold">{analytics?.total_trades ?? "—"}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}