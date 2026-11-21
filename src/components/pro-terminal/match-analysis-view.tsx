import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BarChart3,
  Users,
  Clock,
  AlertCircle,
  TrendingUp,
  History,
} from "lucide-react";

interface MatchAnalysisViewProps {
  matchId: string;
}

/**
 * Match Analysis View - Detailed analysis for a single match
 */
export function MatchAnalysisView({ matchId }: MatchAnalysisViewProps) {
  // Mock data - replace with real data from queries
  const match = {
    id: matchId,
    team1: "FaZe Clan",
    team2: "G2 Esports",
    tournament: "IEM Katowice 2026",
    format: "BO3",
    startTime: "2026-11-21T18:00:00Z",
    status: "live" as const,
    score: "2 - 0",
    liveTime: "45min",
  };

  const anomalyScore = 92;
  const wallets = 4;
  const totalVolume = "$125,000";

  return (
    <div className="space-y-6">
      {/* Match Header */}
      <Card className="p-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold mb-1">
              {match.team1} vs. {match.team2}
            </h2>
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="outline">{match.format}</Badge>
              <span className="text-sm text-muted-foreground">{match.tournament}</span>
              <Badge variant={match.status === "live" ? "destructive" : "secondary"}>
                {match.status === "live" ? "AO VIVO" : match.status}
              </Badge>
            </div>
            {match.status === "live" && (
              <p className="text-lg font-bold">
                {match.score} ({match.liveTime})
              </p>
            )}
          </div>
          {match.status === "live" && anomalyScore && (
            <div className="text-right">
              <Badge variant="destructive" className="text-sm">
                <AlertCircle className="mr-1 size-3" />
                Anomaly: {anomalyScore}
              </Badge>
            </div>
          )}
        </div>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="overview">
            <BarChart3 className="mr-2 size-4" />
            Visão Geral
          </TabsTrigger>
          <TabsTrigger value="wallets">
            <Users className="mr-2 size-4" />
            Carteiras
          </TabsTrigger>
          <TabsTrigger value="market">
            <TrendingUp className="mr-2 size-4" />
            Market Flow
          </TabsTrigger>
          <TabsTrigger value="anomaly">
            <AlertCircle className="mr-2 size-4" />
            Anomaly
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-2 size-4" />
            Histórico
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab match={match} anomalyScore={anomalyScore} wallets={wallets} totalVolume={totalVolume} />
        </TabsContent>

        <TabsContent value="wallets" className="mt-4">
          <WalletsTab match={match} />
        </TabsContent>

        <TabsContent value="market" className="mt-4">
          <MarketTab match={match} />
        </TabsContent>

        <TabsContent value="anomaly" className="mt-4">
          <AnomalyTab match={match} anomalyScore={anomalyScore} />
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          <HistoryTab match={match} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function OverviewTab({
  match,
  anomalyScore,
  wallets,
  totalVolume,
}: {
  match: typeof mockMatch;
  anomalyScore: number | null;
  wallets: number;
  totalVolume: string;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Estatísticas do Jogo</h3>
        <div className="space-y-2">
          <StatItem label="Formato" value={match.format} />
          <StatItem label="Status" value={match.status} />
          <StatItem label="Início" value={match.startTime} />
          <StatItem label="Tournament" value={match.tournament} />
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold mb-3">Atividade de Wallet</h3>
        <div className="space-y-2">
          <StatItem label="Carteiras ativas" value={`${wallets}`} />
          <StatItem label="Volume total" value={totalVolume} />
          <StatItem label="Operações" value="24" />
          <StatItem label="Alertas" value="3" />
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold mb-3">Indicadores de Anomalia</h3>
        <div className="space-y-2">
          <StatItem label="Score" value={anomalyScore ? `${anomalyScore}/100` : "N/A"} />
          <StatItem label="Nível" value={anomalyScore && anomalyScore > 80 ? "Crítico" : anomalyScore && anomalyScore > 60 ? "Médio" : "Baixo"} />
          <StatItem label="Cobertura" value="42%" />
          <StatItem label="Duração da anomalia" value="12 min" />
        </div>
      </Card>
    </div>
  );
}

function WalletsTab({ match }: { match: typeof mockMatch }) {
  return (
    <div className="grid gap-4">
      <WalletTradeCard
        wallet="0x1234...abcd"
        action="BUY"
        outcome="Yes"
        amount="$25,000"
        price="1.85"
        time="5 min ago"
      />
      <WalletTradeCard
        wallet="0x5678...efgh"
        action="BUY"
        outcome="Yes"
        amount="$18,500"
        price="1.87"
        time="12 min ago"
      />
      <WalletTradeCard
        wallet="0x9abc...1234"
        action="BUY"
        outcome="Yes"
        amount="$15,200"
        price="1.84"
        time="22 min ago"
      />
    </div>
  );
}

function MarketTab({ match }: { match: typeof mockMatch }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Preço e Volume (últimas 24h)</h3>
        <div className="h-48 bg-muted/20 rounded-md mb-2" />
      </Card>
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Principais Trades</h3>
        <div className="space-y-2">
          {[{ time: "15 min ago", outcome: "Yes (Team1)", price: "1.87", volume: "$45,000" },
            { time: "32 min ago", outcome: "Yes (Team1)", price: "1.85", volume: "$28,000" },
            { time: "48 min ago", outcome: "Yes (Team1)", price: "1.83", volume: "$12,500" }].map(t => (
            <div key={t.time} className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t.time} - {t.outcome}</span>
              <span className="font-mono">{t.price}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function AnomalyTab({ match, anomalyScore }: { match: typeof mockMatch; anomalyScore: number | null }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Análise de Anomalia</h3>
        {anomalyScore ? (
          <div className="space-y-3">
            <div className="text-center">
              <div className="text-4xl font-bold text-destructive mb-1">
                {anomalyScore}/100
              </div>
              <p className="text-sm text-muted-foreground">
                Score calculado baseado em volume, timing e padrão de trades
              </p>
            </div>
            <div className="space-y-2">
              <div>
                <p className="font-medium mb-1 text-sm">Componentes do Score</p>
                <div className="space-y-1">
                  <ScoreComponent name="Volume Repentina" score={25} maxScore={30} />
                  <ScoreComponent name="Timing Sospechoso" score={18} maxScore={25} />
                  <ScoreComponent name="Padrão de Carteiras" score={22} maxScore={25} />
                  <ScoreComponent name="Concentração" score={27} maxScore={30} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">Nenhuma anomalia detectada para esta partida.</p>
        )}
      </Card>
    </div>
  );
}

function HistoryTab({ match }: { match: typeof mockMatch }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Linha do Tempo</h3>
        <div className="space-y-4">
          <HistoryEvent time="2026-11-21T18:00:00Z" title="Início da partida" />
          <HistoryEvent time="2026-11-21T18:05:00Z" title="Primeira anomalia detectada" />
          <HistoryEvent time="2026-11-21T18:15:00Z" title="Score de anomalia atualizado: 92/100" />
          <HistoryEvent time="2026-11-21T18:30:00Z" title="Volume de trades aumentou 3x" />
        </div>
      </Card>
    </div>
  );
}

// Helper components

const mockMatch = {
  id: "test-match-id",
  team1: "FaZe Clan",
  team2: "G2 Esports",
  tournament: "IEM Katowice 2026",
  format: "BO3",
  startTime: "2026-11-21T18:00:00Z",
  status: "live" as const,
  score: "2 - 0",
  liveTime: "45min",
};

function StatItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function WalletTradeCard({
  wallet,
  action,
  outcome,
  amount,
  price,
  time,
}: {
  wallet: string;
  action: "BUY" | "SELL";
  outcome: string;
  amount: string;
  price: string;
  time: string;
}) {
  return (
    <Card className="p-3">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge variant={action === "BUY" ? "default" : "destructive"}>
              {action}
            </Badge>
            <span className="font-mono text-xs">{wallet}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            {outcome} @ {price} = {amount}
          </p>
          <p className="text-xs text-muted-foreground">{time}</p>
        </div>
      </div>
    </Card>
  );
}

function ScoreComponent({ name, score, maxScore }: { name: string; score: number; maxScore: number }) {
  const percentage = Math.round((score / maxScore) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs">{name}</span>
      <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${
            percentage > 70 ? "bg-destructive" : percentage > 40 ? "bg-amber-500" : "bg-success"
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <span className="text-xs font-mono">{score}/{maxScore}</span>
    </div>
  );
}

function HistoryEvent({ time, title }: { time: string; title: string }) {
  return (
    <div className="flex gap-3">
      <span className="text-xs text-muted-foreground whitespace-nowrap">
        {time}
      </span>
      <div className="flex-1 border-l pl-3">
        <p className="text-sm">{title}</p>
      </div>
    </div>
  );
}