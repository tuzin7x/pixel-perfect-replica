import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart3, Users, TrendingUp, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  terminalKeys,
  terminalMoney,
  terminalNumber,
  terminalWalletName,
  terminalShortId,
  terminalTradeValue,
  terminalWalletVolumes,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "./terminal-shared";
import {
  readRecentWalletTrades,
  readWalletDetail,
  readWalletLedger,
} from "@/lib/pro-terminal-readers";

import { reconcileWalletTrades, type WalletReconciliation } from "@/lib/wallet-reconciliation";

interface WalletProfileViewProps {
  address: string;
}

/**
 * Wallet Profile View - Detailed analytics for a wallet
 * Uses real data from the database
 */
export function WalletProfileView({ address }: WalletProfileViewProps) {
  const [tab, setTab] = useState("trades");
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

  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const ledger = useQuery({
    queryKey: [...terminalKeys.all, "reconciliation", wallet?.id],
    enabled: !!wallet && (tab === "positions" || tab === "analysis"),
    queryFn: async ({ signal }) => {
      const asOf = new Date().toISOString();
      const rows = await readWalletLedger(supabase, wallet!.id, asOf, signal);
      return reconcileWalletTrades({ walletId: wallet!.id, trades: rows, asOf });
    },
    staleTime: 60_000,
  });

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

  const analytics = wallet.analytics;
  const volumes = terminalWalletVolumes(recent.data ?? []);
  const volume =
    recent.data && !recent.isError
      ? (volumes.get(wallet.id) ?? (volumes.has(wallet.id) ? null : 0))
      : null;
  const reconciled = ledger.isError ? undefined : ledger.data;

  return (
    <div className="space-y-6">
      <Button
        variant="outline"
        disabled={query.isFetching || recent.isFetching || ledger.isFetching}
        onClick={() => {
          void query.refetch();
          void recent.refetch();
          if (tab === "positions" || tab === "analysis") void ledger.refetch();
        }}
      >
        Atualizar
      </Button>
      {/* Wallet Header */}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1">
            <h2 className="text-xl font-bold mb-1">{terminalWalletName(wallet)}</h2>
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
              {wallet.first_observed_at ? terminalDate(wallet.first_observed_at, timezone) : "—"} |
              Última negociação:{" "}
              {wallet.last_activity_at ? terminalDate(wallet.last_activity_at, timezone) : "—"}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold">{terminalMoney(reconciled?.realizedPnlNetUsd)}</div>
            <span className="text-xs text-muted-foreground">P&L líquido realizado</span>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          title="Negociações acumuladas"
          value={String(analytics?.total_trades ?? "—")}
          change={`Compras: ${analytics?.total_buys ?? "—"} · Vendas: ${analytics?.total_sells ?? "—"}`}
        />
        <StatCard
          title="Volume registrado (24h)"
          value={terminalMoney(volume)}
          change="Compras + vendas, mesmo período do painel"
        />
      </div>
      {recent.isError && <p role="alert">Não foi possível ler o volume das últimas 24h.</p>}
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="trades">
            <History className="mr-2 size-4" />
            Negociações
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
          <ReconciliationState loading={ledger.isPending} failed={ledger.isError} />
          {reconciled && <PositionsTab result={reconciled} />}
          {!!openPositions.length && <RecordedPositions positions={openPositions} />}
        </TabsContent>

        <TabsContent value="markets" className="mt-4">
          <MarketsTab trades={trades} />
        </TabsContent>

        <TabsContent value="analysis" className="mt-4">
          <ReconciliationState loading={ledger.isPending} failed={ledger.isError} />
          {reconciled && <AnalysisTab result={reconciled} />}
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
                Valor: {terminalMoney(terminalTradeValue(trade))} |{" "}
                {trade.timestamp ? terminalDate(trade.timestamp, timezone) : "—"}
              </p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

function ReconciliationState({ loading, failed }: { loading: boolean; failed: boolean }) {
  if (failed)
    return (
      <p role="alert">
        Não foi possível ler todas as operações armazenadas. Atualize para tentar novamente.
      </p>
    );
  return loading ? <p role="status">Carregando histórico registrado…</p> : null;
}

function PositionsTab({ result }: { result: WalletReconciliation }) {
  if (!result.positions.length)
    return (
      <Card className="p-4">Nenhuma posição reconstruível a partir das operações registradas.</Card>
    );
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Compras menos vendas observadas por ativo. O saldo oficial depende do inventário e da
        confirmação dos resgates.
      </p>
      {result.positions.slice(0, 100).map((position) => (
        <Card
          key={`${position.conditionId}:${position.tokenId}:${position.outcomeIndex}`}
          className="space-y-2 p-4 text-sm"
        >
          <h3 className="font-semibold">{position.outcome || "Resultado não informado"}</h3>
          <p title={position.conditionId} className="font-mono text-xs text-muted-foreground">
            {terminalShortId(position.conditionId)}
          </p>
          <p>
            Variação observada: {position.observedNetShares?.toLocaleString("pt-BR") ?? "—"} cotas
          </p>
          <p>
            Posição conciliada: {position.quantity?.toLocaleString("pt-BR") ?? "—"} · Custo de
            aquisição restante: {terminalMoney(position.grossCostBasisUsd)}
          </p>
        </Card>
      ))}
      {result.positions.length > 100 && (
        <p className="text-xs text-muted-foreground">
          Exibindo 100 de {result.positions.length} ativos observados.
        </p>
      )}
    </div>
  );
}

function RecordedPositions({
  positions,
}: {
  positions: { id: string; outcome: string; size: number }[];
}) {
  return (
    <Card className="mt-4 space-y-2 p-4 text-sm">
      <h3 className="font-semibold">Posições salvas</h3>
      <p className="text-xs text-muted-foreground">
        Registros existentes, exibidos separadamente da conciliação.
      </p>
      {positions.map((p) => (
        <p key={p.id}>
          {p.outcome} · {p.size} cotas
        </p>
      ))}
    </Card>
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
    const amount = terminalTradeValue(trade);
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
      <p className="text-xs text-muted-foreground">
        Recorte das 100 negociações mais recentes. Valores brutos de compras e vendas.
      </p>
      {Array.from(marketMap.values()).map((market) => (
        <Card key={market.conditionId} className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Mercado: {terminalShortId(market.conditionId)}</p>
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

function AnalysisTab({ result }: { result: WalletReconciliation }) {
  return (
    <Card className="space-y-4 p-4">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <p className="text-sm text-muted-foreground">Resultado realizado</p>
          <p className="text-xl font-bold">{terminalMoney(result.realizedPnlGrossUsd)}</p>
          <p className="text-xs">Bruto</p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Resultado realizado líquido</p>
          <p className="text-xl font-bold">{terminalMoney(result.realizedPnlNetUsd)}</p>
          <p className="text-xs">Após taxas verificadas</p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Resultado não realizado</p>
          <p className="text-xl font-bold">{terminalMoney(result.unrealizedPnlGrossUsd)}</p>
          <p className="text-xs">Com preço verificado</p>
        </div>
      </div>
      {result.observations.invalidTrades > 0 && (
        <p className="text-sm text-muted-foreground">
          {result.observations.invalidTrades} registros sem identidade ou dados válidos para a
          conciliação.
        </p>
      )}
      {!result.inventoryReconciled && (
        <p className="text-sm text-muted-foreground">
          P&L indisponível. Faltam evidências de inventário e cobertura integral de operações e
          liquidações.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 text-sm">
        <p>Compras no histórico armazenado: {terminalMoney(result.observations.buyVolumeUsd)}</p>
        <p>Vendas no histórico armazenado: {terminalMoney(result.observations.sellVolumeUsd)}</p>
      </div>
    </Card>
  );
}
