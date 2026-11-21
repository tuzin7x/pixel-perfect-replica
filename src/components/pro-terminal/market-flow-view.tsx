import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Filter, RefreshCw, TrendingUp, Users, Clock, AlertCircle } from "lucide-react";

/**
 * Market Flow View - Shows buying/selling flow analysis
 */
export function MarketFlowView() {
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
        <Select defaultValue="all">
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

      {/* Market Summary */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp className="size-5 text-blue-500" />
            <p className="text-sm text-muted-foreground">Total Volume</p>
          </div>
          <p className="text-2xl font-bold">$45M</p>
          <p className="text-xs text-muted-foreground">+12% esta semana</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Users className="size-5 text-green-500" />
            <p className="text-sm text-muted-foreground">Carteiras Ativas</p>
          </div>
          <p className="text-2xl font-bold">1.2k</p>
          <p className="text-xs text-muted-foreground">Únicas este mês</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="size-5 text-amber-500" />
            <p className="text-sm text-muted-foreground">Anomalias Hoje</p>
          </div>
          <p className="text-2xl font-bold">18</p>
          <p className="text-xs text-muted-foreground">Do TOP 100</p>
        </Card>
      </div>

      {/* Market List */}
      <div className="grid gap-4">
        {markets.map(market => (
          <MarketCard key={market.id} market={market} />
        ))}
      </div>
    </div>
  );
}

const markets = [
  {
    id: "1",
    match: "FaZe vs G2 - Winner",
    tournament: "IEM Katowice 2026",
    buyVolume: "$65K",
    sellVolume: "$60K",
    netFlow: "+$5K (BUY)",
    liquidity: "High",
    odds: "1.85",
  },
  {
    id: "2",
    match: "Vitality vs Heroic - Map 1",
    tournament: "BLAST Premier",
    buyVolume: "$42K",
    sellVolume: "$38K",
    netFlow: "+$4K (BUY)",
    liquidity: "Medium",
    odds: "1.92",
  },
  {
    id: "3",
    match: "Team Liquid vs Navi - Winner",
    tournament: "ESL Pro League",
    buyVolume: "$28K",
    sellVolume: "$32K",
    netFlow: "-$4K (SELL)",
    liquidity: "High",
    odds: "2.15",
  },
  {
    id: "4",
    match: "Cloud9 vs Fnatic - Map 2",
    tournament: "ELEAGUE",
    buyVolume: "$15K",
    sellVolume: "$18K",
    netFlow: "-$3K (SELL)",
    liquidity: "Low",
    odds: "1.88",
  },
];

interface MarketCardProps {
  market: typeof markets[0];
}

function MarketCard({ market }: MarketCardProps) {
  const flowColor = market.netFlow.includes("BUY") ? "text-green-500" : "text-destructive";
  const flowBadge = market.netFlow.includes("BUY") ? "success" : "destructive";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <h3 className="font-semibold mb-1">{market.match}</h3>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{market.tournament}</Badge>
            <span>Liquidity: {market.liquidity}</span>
            <span>Odds: {market.odds}</span>
          </div>
          <div className="flex items-center gap-4 mt-2 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">COMPRAS</p>
              <p className="font-semibold">{market.buyVolume}</p>
            </div>
            <div className="border-l h-8" />
            <div>
              <p className="text-xs text-muted-foreground">VENDAS</p>
              <p className="font-semibold">{market.sellVolume}</p>
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className={`font-bold ${flowColor} mb-1`}>
            {market.netFlow}
          </div>
        </div>
      </div>
    </Card>
  );
}