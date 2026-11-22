import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  readTrackedWallets,
  readAnomalyRanking,
  readRecentWalletTrades,
} from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMoney,
  terminalTradeTotal,
  terminalWalletName,
} from "@/lib/pro-terminal-view";
import { getTerminalSyncStatus } from "@/lib/pro-terminal.functions";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { MatchLink, WalletLink, terminalDate, terminalMatchName } from "./terminal-shared";

export function DashboardView() {
  const { polling, timezone, isAdmin } = useTerminalPreferences();
  const getStatus = useServerFn(getTerminalSyncStatus);
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const walletsQuery = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: ({ signal }) => readTrackedWallets(supabase, signal),
    ...options,
  });
  const anomalyQuery = useQuery({
    queryKey: terminalKeys.anomalies(10),
    queryFn: ({ signal }) => readAnomalyRanking(supabase, 10, signal),
    ...options,
  });
  const tradesQuery = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    ...options,
  });
  const syncQuery = useQuery({
    queryKey: [...terminalKeys.all, "sync-status"],
    queryFn: () => getStatus(),
    enabled: isAdmin,
    ...options,
  });
  const wallets = walletsQuery.data ?? [],
    anomalies = anomalyQuery.data ?? [];
  const active = wallets.filter(
    (w) => Date.parse(w.last_activity_at ?? "") >= Date.now() - 86400_000,
  ).length;
  const failed =
    walletsQuery.isError || anomalyQuery.isError || tradesQuery.isError || syncQuery.isError;
  const status = !isAdmin
    ? "Restrito a administradores"
    : syncQuery.isError
      ? "Falha na leitura"
      : !syncQuery.data
        ? "Sem execução registrada"
        : syncQuery.data.status === "success"
          ? "Última execução concluída"
          : syncQuery.data.status === "running"
            ? "Última execução iniciada"
            : syncQuery.data.status === "error"
              ? "Última execução com falha"
              : "Última execução parcial";
  return (
    <div className="space-y-6">
      {failed && (
        <p role="alert" className="text-destructive">
          Não foi possível carregar todos os dados. Atualize para tentar novamente.
        </p>
      )}
      <Button
        variant="outline"
        disabled={
          walletsQuery.isFetching ||
          anomalyQuery.isFetching ||
          tradesQuery.isFetching ||
          syncQuery.isFetching
        }
        onClick={() => {
          void walletsQuery.refetch();
          void anomalyQuery.refetch();
          void tradesQuery.refetch();
          if (isAdmin) void syncQuery.refetch();
        }}
      >
        Atualizar
      </Button>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">Carteiras monitoradas</p>
          <p className="text-2xl font-bold">{walletsQuery.data ? wallets.length : "—"}</p>
          <p className="text-xs text-muted-foreground">
            {active} ativas nas últimas 24h · até 100 mais recentes
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">Volume de negociações (24h)</p>
          <p className="text-2xl font-bold">
            {terminalMoney(
              tradesQuery.data && !tradesQuery.isError
                ? terminalTradeTotal(tradesQuery.data)
                : null,
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {tradesQuery.data?.length ?? "—"} compras e vendas registradas · janela móvel de 24h
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">Scores salvos por partida</p>
          <p className="text-2xl font-bold">{anomalyQuery.data ? anomalies.length : "—"}</p>
          <p className="text-xs text-muted-foreground">
            Até 10 partidas; sinal de atividade, sem acusação
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">Status do coletor</p>
          <p className="font-semibold">{status}</p>
          <p className="text-xs text-muted-foreground">
            {terminalDate(isAdmin ? syncQuery.data?.created_at : null, timezone)}
          </p>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-2 p-4">
          <h3 className="font-semibold">Ações rápidas</h3>
          {[
            ["/pro-terminal/wallets", "Rastreador de Carteiras"],
            ["/pro-terminal/matches", "Partidas Monitoradas"],
            ["/pro-terminal/anomaly", "Radar de Anomalias"],
            ["/pro-terminal/market-flow", "Fluxo de Mercado"],
            ["/pro-terminal/settings", "Configurações do terminal"],
          ].map(([to, label]) => (
            <Button key={to} asChild variant="outline" className="w-full justify-start">
              <Link to={to!}>{label}</Link>
            </Button>
          ))}
        </Card>
        <Card className="space-y-3 p-4">
          <h3 className="font-semibold">Principais anomalias</h3>
          {anomalies.map((a) => (
            <div key={a.match_id} className="rounded-lg border p-3">
              <MatchLink id={a.match_id}>{terminalMatchName(a.match)}</MatchLink>
              <p className="text-sm">Pontuação: {a.score}/100</p>
            </div>
          ))}
          {!anomalyQuery.isPending && !anomalyQuery.isError && !anomalies.length && (
            <p className="text-sm text-muted-foreground">
              Sem pontuações por partida gravadas. Confira os alertas individuais no radar.
            </p>
          )}
        </Card>
        <Card className="space-y-3 p-4">
          <h3 className="font-semibold">Últimas atividades registradas</h3>
          {wallets.slice(0, 3).map((w) => (
            <div key={w.id} className="rounded-lg border p-3 text-sm">
              <WalletLink address={w.address}>{terminalWalletName(w)}</WalletLink>
              <p className="text-muted-foreground">
                {w.analytics?.total_trades ?? "—"} negociações ·{" "}
                {terminalDate(w.last_activity_at, timezone)}
              </p>
            </div>
          ))}
          {!walletsQuery.isPending && !walletsQuery.isError && !wallets.length && (
            <p className="text-sm text-muted-foreground">Nenhuma carteira registrada.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
