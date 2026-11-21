import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readAnomalyRanking, readIndividualTerminalAnomalies } from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalNumber,
  terminalShortId,
  terminalWalletName,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  MatchLink,
  terminalMatchName,
  terminalDate,
  WalletLink,
} from "./terminal-shared";

import {
  aggregateTerminalAnomalies,
  anomalyLabels,
  anomalyMatchId,
} from "@/lib/terminal-anomalies";
import { uniqueConditionLinks } from "@/lib/terminal-market-links";
import { useVerifiedTerminalLinks } from "./use-verified-terminal-links";

export function AnomalyRadarView() {
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState("score"),
    [limit, setLimit] = useState(10),
    [alertLimit, setAlertLimit] = useState(10);
  const { polling, preferences, timezone } = useTerminalPreferences();
  const query = useQuery({
    queryKey: terminalKeys.anomalies(50),
    queryFn: ({ signal }) => readAnomalyRanking(supabase, 50, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const alerts = useQuery({
    queryKey: [...terminalKeys.all, "individual-alerts"],
    queryFn: ({ signal }) => readIndividualTerminalAnomalies(supabase, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const verified = useVerifiedTerminalLinks();
  const links = [...(alerts.data?.links ?? []), ...(verified?.links ?? [])];
  const owners = uniqueConditionLinks(links);
  const names = new Map(
    [...(verified?.links.map((link) => link.match) ?? []), ...(alerts.data?.matches ?? [])].map(
      (m) => [m.id, m],
    ),
  );
  const derived = aggregateTerminalAnomalies(
    alerts.data?.linkReadFailed ? [] : (alerts.data?.rows ?? []),
    links,
  ).map((row) => ({ ...row, match: names.get(row.match_id) }));
  const storedIds = new Set((query.data ?? []).map((row) => row.match_id));
  const matchingAlerts = (alerts.data?.rows ?? []).filter((row) => {
    const match = names.get(anomalyMatchId(row, owners));
    return (
      Number(row.score) >= preferences.minScore &&
      terminalMatchesSearch(
        search,
        row.condition_id,
        row.wallet?.alias,
        row.wallet?.address,
        anomalyLabels[row.anomaly_type],
        terminalMatchName(match),
      )
    );
  });
  const rows = [...(query.data ?? []), ...derived.filter((row) => !storedIds.has(row.match_id))]
    .filter(
      (a) =>
        (terminalNumber(a.score) ?? 0) >= preferences.minScore &&
        terminalMatchesSearch(
          search,
          terminalMatchName(a.match),
          a.match?.tournament_name,
          a.match_id,
        ),
    )
    .sort((a, b) =>
      sort === "time"
        ? (Date.parse(b.calculated_at) || 0) - (Date.parse(a.calculated_at) || 0)
        : (terminalNumber(b[sort]) ?? 0) - (terminalNumber(a[sort]) ?? 0),
    );
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar partida, equipe ou mercado..."
        search={search}
        onSearch={(v) => {
          setSearch(v);
          setLimit(10);
          setAlertLimit(10);
        }}
        refreshing={query.isFetching || alerts.isFetching}
        onRefresh={() => {
          void query.refetch();
          void alerts.refetch();
        }}
      >
        <TerminalSelect
          label="Ordenar por"
          value={sort}
          onChange={(v) => {
            setSort(v);
            setLimit(10);
          }}
        >
          <option value="score">Maior pontuação</option>
          <option value="alert_count">Mais alertas individuais</option>
          <option value="wallet_count">Mais carteiras</option>
          <option value="time">Mais recentes</option>
        </TerminalSelect>
      </TerminalToolbar>
      <h3 className="font-semibold">Ranking por partida</h3>
      <p className="text-sm text-muted-foreground">
        {rows.length} partidas no ranking · mínimo visual: {preferences.minScore}/100. Atividade
        atípica não comprova manipulação nem prevê resultado.
      </p>
      <TerminalState
        loading={query.isPending}
        error={query.isError}
        empty={false}
        noun="anomalias"
      />
      {!query.isPending &&
        !alerts.isPending &&
        !query.isError &&
        !alerts.isError &&
        !rows.length && (
          <p className="text-sm text-muted-foreground">
            Não há pontuação por partida nos filtros atuais. Alertas sem vínculo continuam visíveis
            na lista individual.
          </p>
        )}
      <div className="grid gap-4">
        {rows.slice(0, limit).map((a, i) => (
          <Card key={a.match_id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-4">
              <MatchLink id={a.match_id}>
                #{i + 1} · <span>{terminalMatchName(a.match)}</span>
              </MatchLink>
              <strong>{a.score}/100</strong>
            </div>
            <p className="text-xs text-muted-foreground">
              {a.match?.tournament_name} · {terminalDate(a.calculated_at, timezone)}
            </p>
            <p className="text-sm">
              {a.wallet_count ?? "—"} carteiras ·{" "}
              {a.alert_count == null
                ? `${a.trade_count ?? "—"} negociações no score salvo`
                : `${a.alert_count} alertas · maior pontuação registrada`}
            </p>
            <p className="text-xs text-muted-foreground">
              {(a.anomaly_types ?? [])
                .map((t: string) => anomalyLabels[t] ?? "Atividade atípica")
                .join(" · ")}
            </p>
          </Card>
        ))}
      </div>
      {rows.length > limit && (
        <Button variant="outline" onClick={() => setLimit((n) => n + 10)}>
          Ver mais 10 anomalias
        </Button>
      )}
      <section className="space-y-3">
        <h3 className="font-semibold">Anomalias individuais</h3>
        {alerts.data?.linkReadFailed && (
          <p role="alert">Os alertas foram carregados. A consulta dos vínculos falhou.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Alertas não resolvidos, até os 200 mais recentes
          {alerts.data?.limited ? ". Há alertas anteriores fora deste recorte" : ""}.
        </p>
        <TerminalState
          loading={alerts.isPending}
          error={alerts.isError}
          empty={false}
          noun="alertas individuais"
        />
        {alerts.isSuccess && !matchingAlerts.length && (
          <p className="text-sm text-muted-foreground">
            Nenhum alerta individual nos filtros atuais.
          </p>
        )}
        {matchingAlerts.slice(0, alertLimit).map((alert) => {
          const matchId = anomalyMatchId(alert, owners);
          const match = names.get(matchId);
          return (
            <Card key={alert.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <strong>{anomalyLabels[alert.anomaly_type] ?? "Atividade atípica"}</strong>
                <strong>{alert.score}/100</strong>
              </div>
              <p>
                {alert.wallet ? (
                  <WalletLink address={alert.wallet.address}>
                    {terminalWalletName(alert.wallet)}
                  </WalletLink>
                ) : (
                  "Carteira não vinculada"
                )}{" "}
                · {terminalDate(alert.detected_at, timezone)}
              </p>
              <p className="text-muted-foreground">
                {matchId && match ? (
                  <MatchLink id={matchId}>{terminalMatchName(match)}</MatchLink>
                ) : (
                  "Partida sem vínculo confirmado"
                )}{" "}
                ·{" "}
                <span className="font-mono" title={alert.condition_id}>
                  {terminalShortId(alert.condition_id)}
                </span>
              </p>
            </Card>
          );
        })}
        {matchingAlerts.length > alertLimit && (
          <Button variant="outline" onClick={() => setAlertLimit((n) => n + 10)}>
            Ver mais alertas individuais
          </Button>
        )}
      </section>
    </div>
  );
}
