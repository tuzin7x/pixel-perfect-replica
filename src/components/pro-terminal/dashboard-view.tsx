import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import {
  BarChart3,
  Users,
  Clock,
  AlertCircle,
  CheckCircle,
  TrendingUp,
  Zap,
} from "lucide-react";

/**
 * Dashboard View for Pro Terminal
 * Shows overview cards and quick access to main sections
 */
export function DashboardView() {
  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <OverviewCard
          title="Carteiras Monitoradas"
          value="24"
          change="+2 esta semana"
          icon={Users}
          href="/_authenticated/pro-terminal/wallets"
        />
        <OverviewCard
          title="Partidas com Movimento"
          value="8"
          change="Ativo agora"
          icon={TrendingUp}
          href="/_authenticated/pro-terminal/matches"
        />
        <OverviewCard
          title="Anomalias Detectadas"
          value="3"
          change="Score > 70"
          icon={AlertCircle}
          href="/_authenticated/pro-terminal/anomaly"
        />
        <OverviewCard
          title="Status do Monitor"
          value="Ativo"
          change="Última atualização: há 12s"
          icon={Clock}
          href="/_authenticated/pro-terminal/settings"
        />
      </div>

      {/* Quick Actions */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <h3 className="font-semibold mb-3">Ações Rápidas</h3>
          <div className="space-y-2">
            <Link to="/_authenticated/pro-terminal/wallets"><Button variant="outline" className="w-full justify-start"><Users className="mr-2 size-4" />Gerenciar Watchlist</Button></Link>
            <Link to="/_authenticated/pro-terminal/matches"><Button variant="outline" className="w-full justify-start"><Zap className="mr-2 size-4" />Ver Partidas ao Vivo</Button></Link>
            <Link to="/_authenticated/pro-terminal/anomaly"><Button variant="outline" className="w-full justify-start"><BarChart3 className="mr-2 size-4" />Ver Anomaly Radar</Button></Link>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="font-semibold mb-3">Anomaly Radar Top</h3>
          <div className="space-y-3">
            <AnomalyItem score={92} match="FaZe Clan vs. G2" tournament="IEM Katowice 2026" />
            <AnomalyItem score={87} match="Vitality vs. Heroic" tournament="BLAST Premier" />
            <AnomalyItem score={78} match="Team Liquid vs. Navi" tournament="ESL Pro League" />
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="font-semibold mb-3">Últimas Atividades</h3>
          <div className="space-y-3">
            <ActivityItem
              wallet="0x1234...abcd"
              action="compra"
              amount="$12,500"
              market="FaZe vs. G2 - Match Winner"
              time="2 min ago"
            />
            <ActivityItem
              wallet="0x5678...efgh"
              action="venda"
              amount="$8,200"
              market="Vitality vs. Heroic - Map 1"
              time="15 min ago"
            />
            <ActivityItem
              wallet="0x9abc...1234"
              action="nova carteira"
              amount="-"
              market="Auto-descoberta"
              time="1h ago"
            />
          </div>
        </Card>
      </div>
    </div>
  );
}

function OverviewCard({
  title,
  value,
  change,
  icon: Icon,
  href,
}: {
  title: string;
  value: string;
  change: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm text-muted-foreground">{title}</p>
        <Icon className="size-4 text-primary" />
      </div>
      <div className="flex items-baseline gap-2">
        <p className="text-2xl font-bold">{value}</p>
        <Badge variant="secondary" className="text-xs">{change}</Badge>
      </div>
      <Link to={href}>
        <Button variant="link" size="sm" className="p-0">
          Ver detalhes →
        </Button>
      </Link>
    </Card>
  );
}

function AnomalyItem({
  score,
  match,
  tournament,
}: {
  score: number;
  match: string;
  tournament: string;
}) {
  const scoreColor = score >= 80 ? "text-red-500" : score >= 70 ? "text-amber-500" : "text-green-500";
  const badgeVariant = score >= 80 ? "destructive" : score >= 70 ? "warning" : "default";

  return (
    <div className="border rounded-lg p-3">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-semibold">{match}</p>
          <p className="text-xs text-muted-foreground">{tournament}</p>
        </div>
        <Badge variant={badgeVariant as any} className={scoreColor}>
          Score: {score}
        </Badge>
      </div>
    </div>
  );
}

function ActivityItem({
  wallet,
  action,
  amount,
  market,
  time,
}: {
  wallet: string;
  action: string;
  amount: string;
  market: string;
  time: string;
}) {
  return (
    <div className="border rounded-lg p-3 text-sm">
      <div className="flex items-center justify-between mb-1">
        <span className="font-mono text-xs">{wallet}</span>
        <span className="text-xs text-muted-foreground">{time}</span>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-muted-foreground">{action} em {market}</p>
        <span className="font-semibold">{amount}</span>
      </div>
    </div>
  );
}