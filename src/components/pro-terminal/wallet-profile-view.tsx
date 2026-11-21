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

interface WalletProfileViewProps {
  address: string;
}

/**
 * Wallet Profile View - Detailed analytics for a wallet
 */
export function WalletProfileView({ address }: WalletProfileViewProps) {
  // Mock data - replace with real data from queries
  const wallet = {
    address,
    label: "Auto-descoberta: FaZe vs G2 Market",
    source: "automatic" as "automatic",
    firstSeen: "2026-11-21T14:30:00Z",
    lastActivity: "2026-11-21T18:45:00Z",
    trades: 24,
    volume: "$125,000",
    pnl: "+$8,500",
    winRate: "72%",
    sharpeRatio: 2.3,
    maxDrawdown: "12%",
  };

  return (
    <div className="space-y-6">
      {/* Wallet Header */}
      <Card className="p-4">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h2 className="text-xl font-bold mb-1">
              {wallet.label}
            </h2>
            <div className="flex items-center gap-2 mb-2">
              <Badge variant={wallet.source === "automatic" ? "secondary" : "default"}>
                {wallet.source === "automatic" ? "Auto-descoberto" : "Manual"}
              </Badge>
              <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
                {wallet.address}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              Primeira atividade: {wallet.firstSeen}
            </div>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold text-success mb-1">
              {wallet.pnl}
            </div>
            <p className="text-xs text-muted-foreground">P&L Realizado</p>
          </div>
        </div>
      </Card>

      {/* Stats Summary */}
      <div className="grid gap-4 md:grid-cols-4">
        <StatCard title="Trades" value={String(wallet.trades)} change="+5 esta semana" />
        <StatCard title="Volume" value={wallet.volume} change="24h: $45K" />
        <StatCard title="Win Rate" value={wallet.winRate} change="Above avg" />
        <StatCard title="Sharpe" value={wallet.sharpeRatio.toString()} change="Risco-ajustado" />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="trades" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="trades">
            <History className="mr-2 size-4" />
            Trades
          </TabsTrigger>
          <TabsTrigger value="performance">
            <BarChart3 className="mr-2 size-4" />
            Performance
          </TabsTrigger>
          <TabsTrigger value="markets">
            <Users className="mr-2 size-4" />
            Mercados
          </TabsTrigger>
          <TabsTrigger value="anomaly">
            <AlertCircle className="mr-2 size-4" />
            Anomaly
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trades" className="mt-4">
          <TradesTab address={address} />
        </TabsContent>

        <TabsContent value="performance" className="mt-4">
          <PerformanceTab wallet={wallet} />
        </TabsContent>

        <TabsContent value="markets" className="mt-4">
          <MarketsTab address={address} />
        </TabsContent>

        <TabsContent value="anomaly" className="mt-4">
          <AnomalyTab address={address} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ title, value, change }: { title: string; value: string; change: string }) {
  return (
    <Card className="p-4">
      <div className="mb-2">
        <p className="text-xs text-muted-foreground">{title}</p>
      </div>
      <div className="flex items-baseline gap-2">
        <p className="text-2xl font-bold">{value}</p>
      </div>
      <p className="text-xs text-muted-foreground mt-1">{change}</p>
    </Card>
  );
}

function TradesTab({ address }: { address: string }) {
  return (
    <div className="grid gap-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Histórico de Trades</h3>
        <div className="space-y-2">
          {[
            { time: "5 min ago", outcome: "Yes (Team1)", side: "BUY", amount: "$2,500", price: "1.87" },
            { time: "12 min ago", outcome: "Yes (Team1)", side: "BUY", amount: "$1,800", price: "1.85" },
            { time: "22 min ago", outcome: "Yes (Team1)", side: "BUY", amount: "$3,200", price: "1.83" },
            { time: "35 min ago", outcome: "Yes (Team1)", side: "BUY", amount: "$5,000", price: "1.85" },
          ].map(t => (
            <div key={t.time} className="flex items-center justify-between p-2 border rounded">
              <div>
                <Badge variant={t.side === "BUY" ? "default" : "destructive"}>
                  {t.side}
                </Badge>
                <span className="ml-2 text-sm">{t.outcome}</span>
              </div>
              <div className="text-right">
                <p className="font-mono text-sm">{t.amount} @ {t.price}</p>
                <p className="text-xs text-muted-foreground">{t.time}</p>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function PerformanceTab({ wallet }: { wallet: typeof mockWallet }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Desempenho Financeiro</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground mb-2">Retorno Sobre o Investimento (ROI)</p>
            <div className="text-3xl font-bold text-success mb-2">
              {wallet.pnl}
            </div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div className="h-full bg-success rounded-full" style={{ width: "72%" }} />
            </div>
          </div>
          <div>
            <p className="text-sm text-muted-foreground mb-2">Taxa de Acerto</p>
            <div className="text-3xl font-bold mb-2">
              {wallet.winRate}
            </div>
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div className="h-full bg-blue-500 rounded-full" style={{ width: "72%" }} />
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold mb-3">Métricas de Risco</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Sharpe Ratio</p>
            <p className="text-xl font-bold">{wallet.sharpeRatio}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Max Drawdown</p>
            <p className="text-xl font-bold text-destructive">{wallet.maxDrawdown}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Volatilidade</p>
            <p className="text-xl font-bold">18.5%</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function MarketsTab({ address }: { address: string }) {
  return (
    <div className="grid gap-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Mercados Negociados</h3>
        <div className="space-y-2">
          {[
            { name: "FaZe vs G2 - Winner", conditionId: "cond1", trades: 12, volume: "$65K" },
            { name: "Vitality vs Heroic - Map 1", conditionId: "cond2", trades: 8, volume: "$32K" },
            { name: "Team Liquid vs Navi - Winner", conditionId: "cond3", trades: 4, volume: "$28K" },
          ].map(m => (
            <div key={m.conditionId} className="flex items-center justify-between p-2 border rounded">
              <div>
                <p className="font-medium">{m.name}</p>
                <p className="text-xs text-muted-foreground">
                  {m.trades} trades · {m.volume}
                </p>
              </div>
              <Badge variant="outline" className="text-xs">cond1</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function AnomalyTab({ address }: { address: string }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Detector de Anomalias</h3>
        <div className="text-center py-8">
          <p className="text-muted-foreground mb-2">
            Esta carteira não tem anomalias destacadas
          </p>
          <p className="text-xs text-muted-foreground">
            Score de anomalia: 45/100 (baixo)
          </p>
        </div>
      </Card>
    </div>
  );
}

const mockWallet = {
  address: "0x1234567890abcdef1234567890abcdef12345678",
  label: "Auto-descoberto",
  source: "automatic" as const,
  firstSeen: "2026-11-21T14:30:00Z",
  lastActivity: "2026-11-21T18:45:00Z",
  trades: 24,
  volume: "$125,000",
  pnl: "+$8,500",
  winRate: "72%",
  sharpeRatio: 2.3,
  maxDrawdown: "12%",
};