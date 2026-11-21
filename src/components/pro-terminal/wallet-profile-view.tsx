import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart3, Users, Clock, AlertCircle, TrendingUp, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  terminalKeys,
  terminalMoney,
  terminalNumber,
  terminalPercent,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "./terminal-shared";
import { readWalletDetail } from "@/lib/pro-terminal-readers";

interface WalletProfileViewProps {
  address: string;
}

/**
 * Wallet Profile View - Detailed analytics for a wallet
 * Uses real data from the database
 */
export function WalletProfileView({ address }: WalletProfileViewProps) {
  const { polling, timezone } = useTerminalPreferences();
  const query = useQuery({
    queryKey: terminalKeys.wallet(address),
    queryFn: ({ signal }) => readWalletDetail(supabase, address, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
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
          <p role={query.isError ? "alert" : undefined}>
            {query.isError ? "Não foi possível carregar a carteira." : "Carteira não encontrada."}
          </p>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Tentar novamente
          </Button>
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
  const pnl = terminalNumber(analyticsTyped.realized_pnl);
  const pnlFormatted = terminalMoney(pnl);
  const pnlColor =
    pnl === null ? "text-muted-foreground" : pnl >= 0 ? "text-success" : "text-destructive";
  const winRate = terminalPercent(analyticsTyped.win_rate);
  const sharpe = terminalNumber(analyticsTyped.sharpe_ratio)?.toFixed(2) ?? "—";
  const volume = terminalMoney(analyticsTyped.total_buy_volume);

  return (
    <div className="space-y-6">
      <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
        Atualizar
      </Button>
      {/* Wallet Header */}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1">
            <h2 className="text-xl font-bold mb-1">{wallet.alias || "Carteira"}</h2>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge
                variant={wallet.source === "manual" ? "default" : "secondary"}
                className="text-xs"
              >
                {wallet.source === "manual"
                  ? "Manual"
                  : wallet.source === "discovered"
                    ? "Descoberta em mercado CS2"
                    : "Auto-descoberto"}
              </Badge>
              <span className="break-all font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
                {wallet.address}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              Primeira observação:{" "}
              {wallet.first_observed_at ? terminalDate(wallet.first_observed_at, timezone) : "N/A"}{" "}
              | Última negociação:{" "}
              {wallet.last_activity_at ? terminalDate(wallet.last_activity_at, timezone) : "N/A"}
            </div>
          </div>
          <div className="text-right">
            <div className={`text-2xl font-bold ${pnlColor} mb-1`}>{pnlFormatted}</div>
            <Badge variant="outline" className="text-xs">
              P&L Realizado
            </Badge>
          </div>
        </div>
      </Card>

      {/* Stats Summary */}
      <div className="grid gap-4 md:grid-cols-4">
        <StatCard
          title="Trades"
          value={String(analyticsTyped?.total_trades ?? "—")}
          change={`Compras: ${analyticsTyped?.total_buys ?? "—"}, Vendas: ${analyticsTyped?.total_sells ?? "—"}`}
        />
        <StatCard title="Volume" value={volume} change="Compras acumuladas" />
        <StatCard title="Taxa de acerto" value={winRate} change="Posições encerradas" />
        <StatCard title="Sharpe" value={sharpe} change="Ajustado ao risco" />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="trades" className="w-full">
        <TabsList className="flex h-auto flex-wrap">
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
          <p className="mb-3 text-xs text-muted-foreground">Até 100 negociações mais recentes.</p>
          <TradesTab trades={trades} timezone={timezone} />
        </TabsContent>

        <TabsContent value="positions" className="mt-4">
          <p className="mb-3 text-xs text-muted-foreground">Até 100 posições abertas.</p>
          <PositionsTab positions={openPositions} />
        </TabsContent>

        <TabsContent value="markets" className="mt-4">
          <MarketsTab trades={trades} />
        </TabsContent>

        <TabsContent value="analysis" className="mt-4">
          <AnalysisTab analytics={analytics} />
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

function TradesTab({ trades, timezone }: { trades: any[]; timezone: string }) {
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
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant={trade.side === "BUY" ? "default" : "destructive"}>
                  {trade.side === "BUY" ? "Compra" : "Venda"}
                </Badge>
                <span className="font-mono text-xs">
                  {trade.outcome} @ {trade.price}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Valor: {terminalMoney(trade.value_usd)} |{" "}
                {trade.timestamp ? terminalDate(trade.timestamp, timezone) : "N/A"}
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
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-medium">{position.outcome}</h4>
              <p className="text-xs text-muted-foreground">
                Tamanho: {position.size} @ {position.avg_price}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold">{terminalMoney(position.unrealized_pnl)}</p>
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
  const marketMap = new Map<
    string,
    { conditionId: string; trades: any[]; totalVolume: number | null }
  >();

  trades.forEach((trade: any) => {
    const cid = trade.condition_id;
    if (!cid) return;
    if (!marketMap.has(cid)) {
      marketMap.set(cid, { conditionId: cid, trades: [], totalVolume: 0 });
    }
    const m = marketMap.get(cid)!;
    m.trades.push(trade);
    const amount = terminalNumber(trade.value_usd);
    m.totalVolume = amount == null || m.totalVolume == null ? null : m.totalVolume + amount;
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
      {Array.from(marketMap.values()).map((market) => (
        <Card key={market.conditionId} className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Mercado: {market.conditionId.slice(0, 16)}...</p>
              <p className="text-xs text-muted-foreground">
                {market.trades.length} trades | Volume: {terminalMoney(market.totalVolume)}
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

function AnalysisTab({ analytics }: { analytics: any }) {
  // Sem dado medido = "—", nunca 0 (R10).
  const pnl = terminalNumber(analytics?.realized_pnl);
  const winRate = terminalNumber(analytics?.win_rate);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Análise Financeira</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground mb-2">Resultado realizado</p>
            <div
              className={`text-3xl font-bold ${pnl === null ? "text-muted-foreground" : pnl >= 0 ? "text-success" : "text-destructive"} mb-2`}
            >
              {terminalMoney(pnl)}
            </div>
            <p className="text-xs text-muted-foreground">
              P&L acumulado das posições encerradas. ROI não calculado sem custo de aquisição
              consolidado.
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground mb-2">Taxa de Acerto</p>
            <div className="text-3xl font-bold mb-2">{terminalPercent(winRate)}</div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full"
                style={{ width: `${Math.max(0, Math.min(100, (winRate ?? 0) * 100))}%` }}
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
            <p className="text-xl font-bold">{terminalNumber(analytics?.sharpe_ratio) ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Queda Máxima (drawdown)</p>
            <p className="text-xl font-bold">{terminalPercent(analytics?.max_drawdown)}</p>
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
