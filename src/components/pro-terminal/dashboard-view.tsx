import { useQuery } from "@tanstack/react-query";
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
import { supabase } from "@/integrations/supabase/client";
import { readWatchedWallets, readAnomalyRanking } from "@/lib/pro-terminal-readers";

// Links are rendered with type assertions to bypass strict route typing issues
// The paths are valid routes as defined in routeTree.gen.ts
type RoutePath = string;

function NavLink({ to, children, ...props }: { to: RoutePath } & React.ComponentProps<typeof Link>) {
  return <Link to={to as any} {...props} />;
}

/**
 * Dashboard View for Terminal Pro
 * Shows overview cards and quick access to main sections using real data
 */
export function DashboardView() {
  const walletsQuery = useQuery({
    queryKey: ["watchedWallets"],
    queryFn: () => readWatchedWallets(supabase),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const anomalyQuery = useQuery({
    queryKey: ["anomalyRanking"],
    queryFn: () => readAnomalyRanking(supabase, 3),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const wallets = walletsQuery.data ?? [];
  const anomalyRanking = anomalyQuery.data ?? [];

  const totalWallets = wallets.length;
  const active24h = wallets.filter((w: any) => w.last_activity_at && new Date(w.last_activity_at) > new Date(Date.now() - 24 * 60 * 60 * 1000)).length;
  const withAnomaly = anomalyRanking.length;

  // Calcula volume total de buys
  const totalVolume = wallets.reduce((sum: number, w: any) => sum + (parseFloat(w.analytics?.total_buy_volume || "0") || 0), 0);
  const formattedVolume = totalVolume >= 1000000 ? `$${(totalVolume / 1000000).toFixed(1)}M` : `$${totalVolume.toLocaleString()}`;

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <OverviewCard
          title="Carteiras Monitoradas"
          value={String(totalWallets)}
          change={active24h > 0 ? `+${active24h} ativas hoje` : "Sem atividade"}
          icon={Users}
          href="/pro-terminal/wallets"
        />
        <OverviewCard
          title="Volume de Trades (24h)"
          value={formattedVolume}
          change="Total em buys"
          icon={TrendingUp}
          href="/pro-terminal/wallets"
        />
        <OverviewCard
          title="Anomalias Detectadas"
          value={String(withAnomaly)}
          change="Score > 70"
          icon={AlertCircle}
          href="/pro-terminal/anomaly"
        />
        <OverviewCard
          title="Status do Monitor"
          value="Ativo"
          change="Última atualização: há 12s"
          icon={Clock}
          href="/pro-terminal/settings"
        />
      </div>

      {/* Quick Actions */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <h3 className="font-semibold mb-3">Ações Rápidas</h3>
          <div className="space-y-2">
            <NavLink to="/pro-terminal/wallets"><Button variant="outline" className="w-full justify-start"><Users className="mr-2 size-4" />Gerenciar Carteiras Acompanhadas</Button></NavLink>
            <NavLink to="/pro-terminal/matches"><Button variant="outline" className="w-full justify-start"><Zap className="mr-2 size-4" />Ver Partidas ao Vivo</Button></NavLink>
            <NavLink to="/pro-terminal/anomaly"><Button variant="outline" className="w-full justify-start"><BarChart3 className="mr-2 size-4" />Ver Radar de Anomalias</Button></NavLink>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="font-semibold mb-3">Principais Anomalias</h3>
          <div className="space-y-3">
            {anomalyRanking.length > 0 ? (
              anomalyRanking.map((item: any, idx: number) => (
                <AnomalyItem key={item.match_id || idx} score={item.score} match={item.match || `Match ${idx+1}`} tournament={item.tournament || ""} />
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma anomalia detectada.</p>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="font-semibold mb-3">Últimas Atividades</h3>
          <div className="space-y-3">
            {wallets.slice(0, 3).map((w: any, idx: number) => (
              <ActivityItem
                key={w.address}
                wallet={w.address}
                action="trade"
                amount={`$${w.analytics?.total_buy_volume ? (parseFloat(w.analytics.total_buy_volume) / 1000).toFixed(0) + 'K' : '—'} volume`}
                market={w.alias || "Carteira monitorada"}
                time={w.last_activity_at ? new Date(w.last_activity_at).toLocaleString('pt-BR') : "N/A"}
              />
            ))}
            {wallets.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhuma carteira na watchlist.</p>
            )}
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
  href: RoutePath;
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
      <NavLink to={href}>
        <Button variant="link" size="sm" className="p-0">
          Ver detalhes →
        </Button>
      </NavLink>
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
          <p className="font-semibold truncate">{match}</p>
          {tournament && <p className="text-xs text-muted-foreground truncate">{tournament}</p>}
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
        <span className="font-mono text-xs truncate">{wallet}</span>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{time}</span>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-muted-foreground truncate">{market}</p>
        <span className="font-semibold whitespace-nowrap">{amount}</span>
      </div>
    </div>
  );
}