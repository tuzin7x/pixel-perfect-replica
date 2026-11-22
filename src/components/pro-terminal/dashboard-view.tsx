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
import { useTerminalLargeMovements } from "@/lib/use-terminal-large-movements";
import { MatchLink, WalletLink, terminalDate, terminalMatchName } from "./terminal-shared";
import { LargeMovementList } from "./large-movement-list";

export function DashboardView() {
  const { polling, timezone, isAdmin, preferences } = useTerminalPreferences();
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
  const large = useTerminalLargeMovements(
    tradesQuery.isError ? undefined : tradesQuery.data,
    tradesQuery.dataUpdatedAt,
    preferences.minTradeUsd,
  );
  const featured = wallets
    .flatMap((wallet) => {
      const evidence = large.wallets.get(wallet.id);
      return evidence ? [{ wallet, evidence }] : [];
    })
    .sort((a, b) => Date.parse(b.evidence.lastAt) - Date.parse(a.evidence.lastAt));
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
          <p className="text-sm text-muted-foreground">Grandes carteiras (24h)</p>
          <p className="text-2xl font-bold">
            {tradesQuery.isSuccess && !large.error ? large.wallets.size : "—"}
          </p>
          <p className="text-xs text-muted-foreground">
            Mínimo de {terminalMoney(preferences.minTradeUsd)} por operação ou entrada no mesmo
            mercado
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
            ["/pro-terminal/wallets", "Radar de Grandes Carteiras"],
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
          <h3 className="font-semibold">Atividade das grandes carteiras</h3>
          {featured.slice(0, 3).map(({ wallet: w, evidence }) => (
            <div key={w.id} className="rounded-lg border p-3 text-sm">
              <WalletLink address={w.address}>{terminalWalletName(w)}</WalletLink>
              <p className="text-muted-foreground">
                {terminalMoney(Math.max(evidence.largestTradeUsd, evidence.peakEntryUsd))} ·{" "}
                {terminalDate(evidence.lastAt, timezone)}
              </p>
            </div>
          ))}
          {walletsQuery.isSuccess && tradesQuery.isSuccess && !large.error && !featured.length && (
            <p className="text-sm text-muted-foreground">
              Nenhuma grande carteira na lista carregada.
            </p>
          )}
        </Card>
      </div>
      <section className="space-y-3">
        <h2 className="font-semibold">Movimentações relevantes nas últimas 24h</h2>
        {large.error && (
          <p role="alert" className="text-sm text-destructive">
            {large.error}
          </p>
        )}
        {tradesQuery.isSuccess && !large.error && (
          <LargeMovementList
            movements={large.movements.slice(0, 5)}
            timezone={timezone}
            wallets={wallets}
          />
        )}
        <Link to="/pro-terminal/anomaly" className="text-sm text-primary hover:underline">
          Abrir histórico de movimentações
        </Link>
      </section>
    </div>
  );
}
