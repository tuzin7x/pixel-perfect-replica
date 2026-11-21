import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Filter, RefreshCw, Users, Clock, AlertCircle } from "lucide-react";

/**
 * Wallet List View - Shows all tracked wallets
 */
export function WalletListView() {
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
        <Button variant="outline" size="sm">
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
          <p className="text-2xl font-bold">24</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="size-5 text-green-500" />
            <p className="text-sm text-muted-foreground">Ativas (24h)</p>
          </div>
          <p className="text-2xl font-bold">18</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="size-5 text-amber-500" />
            <p className="text-sm text-muted-foreground">Com Anomalia</p>
          </div>
          <p className="text-2xl font-bold">3</p>
        </Card>
      </div>

      {/* Wallet List */}
      <div className="grid gap-4">
        {mockWallets.map(wallet => (
          <WalletCard key={wallet.address} wallet={wallet} />
        ))}
      </div>

      {mockWallets.length > 10 && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm">
            Ver mais 10 carteiras
          </Button>
        </div>
      )}
    </div>
  );
}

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
  {
    address: "0xf851a98b3cd24e...",
    label: "Auto-descoberta: FaZe vs G2",
    source: "automatic" as const,
    trades: 67,
    volume: "$450K",
    pnl: "-$12,000",
    winRate: "54%",
    anomalyScore: 92,
    lastActivity: "5 min ago"
  },
  {
    address: "0x9c45e2b3a7f8d...",
    label: "Vitality Fan",
    source: "manual" as const,
    trades: 31,
    volume: "$180K",
    pnl: "+$45,000",
    winRate: "81%",
    anomalyScore: null,
    lastActivity: "12 min ago"
  },
];

interface WalletCardProps {
  wallet: typeof mockWallets[0];
}

function WalletCard({ wallet }: WalletCardProps) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Badge variant={wallet.source === "manual" ? "default" : "secondary"}>
              {wallet.source === "manual" ? "Manual" : "Auto"}
            </Badge>
            <span className="font-mono text-xs text-muted-foreground bg-muted/50 px-2 py-0.5 rounded">
              {wallet.address}
            </span>
          </div>
          <h3 className="font-semibold mb-2">{wallet.label}</h3>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span>{wallet.trades} trades</span>
            <span>{wallet.volume}</span>
            <span>Win Rate: {wallet.winRate}</span>
            <span>Última: {wallet.lastActivity}</span>
          </div>
        </div>
        <div className="text-right">
          <div className={`text-lg font-bold mb-1 ${wallet.pnl.startsWith('+') ? "text-success" : "text-destructive"}`}>
            {wallet.pnl}
          </div>
          {wallet.anomalyScore && (
            <Badge variant="destructive" className="text-xs">
              Anomaly: {wallet.anomalyScore}
            </Badge>
          )}
        </div>
      </div>
    </Card>
  );
}