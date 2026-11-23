import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { readMatchDetail, readMatchAnomalies, WalletTradeRow, WalletAddressRow } from "@/lib/pro-terminal-readers";
import {
  readTerminalMatchAnalysisDetail,
  readTerminalMatchAnalysisTrades,
  readTerminalMatchAnalysisAnomalies,
} from "@/lib/pro-terminal.functions";
import { terminalKeys, terminalMoney, terminalWalletName } from "@/lib/pro-terminal-view";
import { conditionKey, uniqueConditionLinks, verifiedConditionMarketLabels } from "@/lib/terminal-market-links";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { matchMapsQuery } from "@/lib/queries";
import {
  TerminalState,
  WalletLink,
  terminalMatchName,
  terminalDate,
  terminalStatus,
} from "./terminal-shared";

import { MarketEvidencePanel, type TerminalMarketInspection } from "./market-evidence-panel";
import { LargeMovementList } from "./large-movement-list";
import { DEFAULT_LARGE_TRADE_USD } from "@/features/terminal/lib/terminal-large-movements";
import { useTerminalLargeMovements } from "@/lib/use-terminal-large-movements";
import { movementContext } from "@/features/terminal/lib/terminal-movement-context";
import { WalletNetworkPanel } from "./wallet-network-panel";
import { MatchTimeline } from "./match-timeline";
import { LiveMatchBoard } from "./live-match-board";
import {
  useTerminalInspectedLinks,
  useVerifiedTerminalLinks,
  type TerminalInspectedLink,
} from "./use-verified-terminal-links";

type LinkedTrade = WalletTradeRow & { wallet?: Pick<WalletAddressRow, "id" | "address" | "alias"> | null };

type TimelineInspection = {
  matchId: string;
  asOf: number;
  market: TerminalMarketInspection | null;
};
const NO_CONDITIONS: readonly string[] = [];

export function MatchAnalysisView({ matchId }: { matchId: string }) {
  const client = useQueryClient();
  const inspected = useTerminalInspectedLinks();
  const [inspection, setInspection] = useState<TimelineInspection | null>(null);
  const { polling, timezone, preferences } = useTerminalPreferences();
  const getMatchDetail = useServerFn(readTerminalMatchAnalysisDetail);
  const getMatchTrades = useServerFn(readTerminalMatchAnalysisTrades);
  const getMatchAnomalies = useServerFn(readTerminalMatchAnalysisAnomalies);
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const detail = useQuery({
    queryKey: [...terminalKeys.all, "match", matchId],
    queryFn: async () => JSON.parse(await getMatchDetail({ data: { matchId } })) as Awaited<ReturnType<typeof readMatchDetail>>,
    ...options,
  });
  const maps = useQuery({
    ...matchMapsQuery(matchId),
    ...options,
    enabled: !!detail.data?.match,
  });
  const confirmedMaps = maps.data?.filter((map) => map.confirmed && map.map);
  const verified = useVerifiedTerminalLinks();
  // A completed mutation updates this cache synchronously, before its observer's
  // batched notification. Reading it here avoids discarding that new proof.
  const inspectedNow =
    client.getQueryData<TerminalInspectedLink[]>(terminalKeys.inspectedLinks) ?? inspected;
  const owners = useMemo(
    () =>
      uniqueConditionLinks([
        ...(detail.data?.marketLinks ?? []),
        ...(verified?.links ?? []),
        ...(inspectedNow ?? []),
      ]),
    [detail.data?.marketLinks, verified?.links, inspectedNow],
  );
  const conditions = useMemo(
    () =>
      [...owners]
        .filter(([condition, owner]) => owner === matchId && /^0x[0-9a-f]{64}$/.test(condition))
        .map(([condition]) => condition)
        .sort(),
    [owners, matchId],
  );
  const activeInspection =
    inspection?.matchId === matchId &&
    (!inspection.market || conditions.includes(conditionKey(inspection.market.conditionId)))
      ? inspection
      : null;
  useEffect(() => {
    if (inspection && (!activeInspection || detail.isError)) setInspection(null);
  }, [inspection, activeInspection, detail.isError]);
  const onVerifiedMarket = useCallback(
    (market: TerminalMarketInspection | null) => {
      client.setQueryData<TerminalInspectedLink[]>(terminalKeys.inspectedLinks, (current = []) => [
        ...current.filter((link) => link.match_id !== matchId),
        ...(market
          ? [{ match_id: matchId, condition_id: market.conditionId, marketUrl: market.marketUrl }]
          : []),
      ]);
      const reportedAt = Date.parse(market?.asOf ?? "");
      setInspection({
        matchId,
        asOf: Number.isFinite(reportedAt) ? reportedAt : Date.now(),
        market,
      });
    },
    [client, matchId],
  );
  const trades = useQuery({
    queryKey: [...terminalKeys.all, "match-trades", matchId, conditions],
    enabled: !!detail.data?.match && conditions.length > 0,
    queryFn: async () => {
      if (conditions.length > 10) throw new Error("Há mais mercados do que o limite desta tela.");
      return JSON.parse(await getMatchTrades({ data: { conditionIds: conditions } })) as LinkedTrade[];
    },
    ...options,
  });
  const anomalies = useQuery({
    queryKey: [...terminalKeys.all, "match-anomalies", matchId, conditions],
    enabled: !!detail.data?.match,
    queryFn: async () => JSON.parse(await getMatchAnomalies({ data: { matchId, conditionIds: conditions } })) as Awaited<ReturnType<typeof readMatchAnomalies>>,
    ...options,
  });
  const match = detail.data?.match;
  const minimumUsd = preferences?.minTradeUsd ?? DEFAULT_LARGE_TRADE_USD;
  const inspectedMarket = detail.isSuccess ? (activeInspection?.market ?? null) : null;
  const movementTrades = trades.isSuccess ? trades.data : undefined;
  const context = useMemo(
    () => movementContext(inspectedMarket, movementTrades ?? [], match ?? {}),
    [inspectedMarket, movementTrades, match],
  );
  const largeMoves = useTerminalLargeMovements(
    movementTrades,
    Math.max(trades.dataUpdatedAt, detail.dataUpdatedAt, activeInspection?.asOf ?? 0),
    minimumUsd,
    context,
  );
  const marketNames = useMemo(() => new Map<string, string>(
    [...verifiedConditionMarketLabels(detail.data?.marketLinks ?? [], owners)]
      .map(([id, market]): [string, string] => [id, market.name]),
  ), [detail.data?.marketLinks, owners]);
  return (
    <div className="space-y-6">
      <Button
        variant="outline"
        disabled={detail.isFetching || trades.isFetching || anomalies.isFetching || maps.isFetching}
        onClick={() => {
          void detail.refetch();
          if (conditions.length && match) void trades.refetch();
          if (match) void anomalies.refetch();
          if (match) void maps.refetch();
        }}
      >
        Atualizar
      </Button>
      <TerminalState
        loading={detail.isPending}
        error={detail.isError}
        empty={!match}
        noun="partida"
      />
      {match && (
        <>
          <Card className="space-y-2 p-4">
            <h2 className="text-xl font-bold">{terminalMatchName(match)}</h2>
            {match.status === "upcoming" && (
              <Link
                className="text-sm text-primary hover:underline"
                to="/pro-terminal/signals"
                search={{ match: matchId }}
              >
                Signal Center da partida
              </Link>
            )}
            <p className="text-sm text-muted-foreground">
              {match.tournament_name} · {match.format || "Formato não informado"} ·{" "}
              {terminalStatus(match.status)} · {terminalDate(match.scheduled_at, timezone)}
            </p>
            {match.team1_score != null && match.team2_score != null && (
              <p>
                Placar da série {match.team1_score} × {match.team2_score}
              </p>
            )}
            <p className="text-xs text-muted-foreground">Indicadores de fluxo e anomalia descrevem operações observadas; não são a previsão oficial do bot.</p>
          </Card>
          <LiveMatchBoard
            conditions={conditions}
            marketNames={marketNames}
            trades={trades.isSuccess ? (trades.data ?? []) : []}
            movements={largeMoves.error ? [] : largeMoves.movements}
            asOf={trades.dataUpdatedAt}
            timezone={timezone}
            minUsd={minimumUsd}
            state={!conditions.length ? "unlinked" : trades.isError ? "error" : trades.isPending ? "loading" : "ready"}
            anomalyScore={detail.data?.anomalyScore?.score}
            scheduledAt={match.scheduled_at}
            matchStatus={match.status}
            inspection={inspectedMarket}
          />
          <Card className="space-y-2 p-4">
            <h3 className="font-semibold">Mapas confirmados</h3>
            <TerminalState
              loading={maps.isPending}
              error={maps.isError}
              empty={!confirmedMaps?.length}
              noun="mapas confirmados"
            />
            <ul className="space-y-1 text-sm">
              {confirmedMaps?.map((map) => (
                <li key={map.id}>
                  {map.map?.display_name}
                  {map.team1_score != null && map.team2_score != null
                    ? ` · ${map.team1_score} × ${map.team2_score}`
                    : ""}
                </li>
              ))}
            </ul>
          </Card>
          <MarketEvidencePanel
            key={matchId}
            matchId={matchId}
            team1={match.team1_name || match.team1?.name || "Equipe 1"}
            team2={match.team2_name || match.team2?.name || "Equipe 2"}
            timezone={timezone}
            markerTrades={trades.isSuccess ? (trades.data ?? []) : []}
            onVerifiedMarket={onVerifiedMarket}
          />
          <MatchTimeline
            key={`timeline:${matchId}`}
            matchId={matchId}
            scheduledAt={match.scheduled_at}
            timezone={timezone}
            conditions={detail.isSuccess ? conditions : NO_CONDITIONS}
            asOf={
              activeInspection?.asOf ??
              Math.max(
                detail.dataUpdatedAt,
                maps.dataUpdatedAt,
                trades.dataUpdatedAt,
                anomalies.dataUpdatedAt,
              )
            }
            maps={maps.isSuccess ? (maps.data ?? []) : undefined}
            trades={trades.isSuccess ? (trades.data ?? []) : undefined}
            alerts={anomalies.isSuccess ? (anomalies.data ?? []) : undefined}
            market={detail.isSuccess ? (activeInspection?.market ?? null) : null}
            inspected={!!activeInspection}
            sources={{
              maps: maps.isError ? "error" : maps.isPending ? "loading" : "ready",
              trades: !conditions.length
                ? "unlinked"
                : trades.isError
                  ? "error"
                  : trades.isPending
                    ? "loading"
                    : "ready",
              alerts: anomalies.isError ? "error" : anomalies.isPending ? "loading" : "ready",
              links: detail.isError ? "error" : "ready",
            }}
          />
          <details className="group rounded-2xl border border-border/70 bg-card/40">
            <summary className="cursor-pointer px-4 py-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              Ver dados técnicos completos: operações, rede de carteiras e alertas
            </summary>
            <div className="space-y-5 px-4 pb-4">
          {detail.isSuccess && trades.isSuccess && (
            <section className="space-y-3" aria-label="Grandes movimentações da partida">
              <h3 className="font-semibold">Grandes movimentações da partida</h3>
              <p className="text-xs text-muted-foreground">
                Recorte das operações vinculadas. A cobertura de preço ou placar é indicada em cada
                observação disponível.
              </p>
              {largeMoves.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {largeMoves.error}
                </p>
              ) : (
                <LargeMovementList
                  movements={largeMoves.movements.slice(0, 8)}
                  timezone={timezone}
                  wallets={(trades.data ?? []).flatMap((trade) =>
                    trade.wallet_id && trade.wallet?.address
                      ? [
                          {
                            id: trade.wallet_id,
                            address: trade.wallet.address,
                            alias: trade.wallet.alias ?? null,
                          },
                        ]
                      : [],
                  )}
                />
              )}
            </section>
          )}
          <Card className="space-y-3 p-4">
            <h3 className="font-semibold">Negociações vinculadas</h3>
            <p className="text-xs text-muted-foreground">
              Até 200 negociações recentes por mercado, no máximo 10 mercados. Atividade atípica não
              comprova manipulação nem prevê o vencedor.
            </p>
            {!conditions.length ? (
              <p>
                Nenhum mercado confirmado para esta partida. Consulte as evidências do mercado para
                tentar verificar o vínculo.
              </p>
            ) : (
              <TerminalState
                loading={trades.isPending}
                error={trades.isError}
                empty={!trades.data?.length}
                noun="negociações"
              />
            )}
            {trades.data?.map((t) => (
              <div key={t.id} className="rounded-md border p-3 text-sm">
                {t.wallet?.address ? (
                  <WalletLink address={t.wallet.address}>{terminalWalletName(t.wallet)}</WalletLink>
                ) : (
                  <span>Carteira não vinculada</span>
                )}
                <p>
                  {t.side === "BUY" ? "Compra" : "Venda"} · {t.outcome} ·{" "}
                  {terminalMoney(t.value_usd)} · {terminalDate(t.timestamp, timezone)}
                </p>
              </div>
            ))}
          </Card>
          {!!trades.data?.length && !trades.isError && (
            <WalletNetworkPanel
              trades={trades.data}
              asOf={trades.dataUpdatedAt}
              timezone={timezone}
            />
          )}
          <Card className="space-y-3 p-4">
            <h3 className="font-semibold">Anomalias não resolvidas</h3>
            <TerminalState
              loading={anomalies.isPending}
              error={anomalies.isError}
              empty={!anomalies.data?.length}
              noun="anomalias"
            />
            {anomalies.data?.map((a) => (
              <p key={a.id} className="text-sm">
                Pontuação: {a.score}/100 · {terminalDate(a.detected_at, timezone)}
              </p>
            ))}
          </Card>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
