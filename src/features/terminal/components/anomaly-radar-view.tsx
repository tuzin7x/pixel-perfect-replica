import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useLocation } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { ArrowUpRight, Radar } from "lucide-react";
import { recordedMarketKind, scoreIntensity } from "@/features/terminal/lib/terminal-friendly-copy";
import { RadarRanking } from "./radar-ranking";
import { TerminalPageIntro, TerminalExplain, friendlyCard, friendlyAction } from "./terminal-friendly";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { MAX_CLOSED_MARKET_CONDITIONS } from "@/lib/polymarket/market-data";
import { verifyTerminalArchivedLinks } from "@/lib/pro-terminal.functions";
import {
  readAnomalyRanking,
  readFullTerminalTrades,
  readIndividualTerminalAnomalies,
  readRecentWalletTrades,
  readTrackedWallets,
} from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalNumber,
  terminalMoney,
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
  terminalStatus,
  WalletLink,
} from "./terminal-shared";

import {
  aggregateTerminalAnomalies,
  anomalyLabels,
  anomalyMatchId,
  terminalAlertTitle,
} from "@/features/terminal/lib/terminal-anomalies";
import { conditionKey, uniqueConditionLinks, verifiedConditionMarketLabels } from "@/lib/terminal-market-links";
import {
  useTerminalInspectedLinks,
  useVerifiedTerminalLinks,
  type TerminalInspectedLink,
} from "./use-verified-terminal-links";
import { AnomalyInvestigation, type InvestigationMatchState } from "./anomaly-investigation";
import { largeWalletMarketKey } from "@/features/terminal/lib/terminal-large-movements";
import { useTerminalLargeMovements, largeMovementLabels } from "@/lib/use-terminal-large-movements";
import { LargeMovementList } from "./large-movement-list";
import { parseTerminalDeepLink, terminalMovementHash } from "@/features/terminal/lib/terminal-deep-links";

const recordedScore = (value: unknown) => {
  const score = terminalNumber(value);
  return score != null && score >= 0 && score <= 100 ? score : null;
};
const tradeKinds = [
  "large-buy",
  "large-sell",
  "accumulated-entry",
  "side-switch",
  "burst",
  "correlated",
  "exposure-change",
] as const;

export function AnomalyRadarView() {
  const currentHash = useLocation({ select: (location) => location.hash });
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState("score"),
    [matchStatus, setMatchStatus] = useState("all"),
    [limit, setLimit] = useState(10),
    [alertLimit, setAlertLimit] = useState(10),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMovementId, setSelectedMovementId] = useState<string | null>(null);
  const lastFocusedMovement = useRef<string | null>(null);
  const lastFocusedAlert = useRef<string | null>(null);
  const [scope, setScope] = useState("large");
  const [period, setPeriod] = useState("24h");
  const [movementKind, setMovementKind] = useState("all");
  const [movementLimit, setMovementLimit] = useState(10);
  const [checkedArchives, setCheckedArchives] = useState<Set<string>>(() => new Set());
  // The overview links directly to a specific stored anomaly. Never infer an
  // alert from a hash: only select an ID that exists in the authorized reader.
  useEffect(() => {
    const link = parseTerminalDeepLink(currentHash);
    if (link?.kind === "alert") {
      setScope("history");
      setSelectedId(link.id);
      setSelectedMovementId(null);
      setAlertLimit(200);
      return;
    }
    if (link?.kind === "movement") {
      setScope("large");
      setPeriod("24h");
      setMovementKind("all");
      setMatchStatus("all");
      setSearch("");
      setSelectedId(null);
      setSelectedMovementId(link.id);
    }
  }, [currentHash]);
  const { polling, preferences, timezone } = useTerminalPreferences();
  const cache = useQueryClient();
  const verifyArchive = useServerFn(verifyTerminalArchivedLinks);
  const archiveVerification = useMutation({
    mutationFn: (conditionIds: string[]) => verifyArchive({ data: { conditionIds } }),
    onSuccess: ({ checkedConditions, links }) => {
      setCheckedArchives((previous) => new Set([...previous, ...checkedConditions]));
      cache.setQueryData<TerminalInspectedLink[]>(terminalKeys.inspectedLinks, (current = []) => {
        const fresh = new Set(links.map((link) => `${link.condition_id}:${link.match_id}`));
        return [
          ...current.filter((link) => !fresh.has(`${link.condition_id}:${link.match_id}`)),
          ...links,
        ];
      });
    },
  });
  const largeScope = scope === "large";
  const historical = useQuery({
    queryKey: [...terminalKeys.all, "trades-all-stored"],
    queryFn: ({ signal }) => readFullTerminalTrades(supabase, new Date().toISOString(), signal),
    enabled: largeScope && period === "all",
    staleTime: 60_000,
  });
  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    enabled: largeScope && period === "24h",
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const catalog = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: ({ signal }) => readTrackedWallets(supabase, signal),
    enabled: largeScope,
    staleTime: 30_000,
  });
  const trades = period === "all" ? historical : recent;
  const large = useTerminalLargeMovements(
    largeScope && !trades.isError ? trades.data : undefined,
    trades.dataUpdatedAt,
    preferences.minTradeUsd,
  );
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
  const inspected = useTerminalInspectedLinks();
  const links = [...(alerts.data?.links ?? []), ...(verified?.links ?? []), ...(inspected ?? [])];
  const owners = uniqueConditionLinks(links);
  const marketLabels = verifiedConditionMarketLabels(alerts.data?.links ?? [], owners);
  const names = new Map(
    [
      ...(verified?.links.map((link) => link.match) ?? []),
      ...(inspected?.flatMap((link) => (link.match ? [link.match] : [])) ?? []),
      ...(alerts.data?.matches ?? []),
    ].map((m) => [m.id, m]),
  );
  const archiveCandidates = [
    ...new Set(
      (largeScope
        ? large.movements.map((movement) => movement.conditionId)
        : (alerts.data?.rows ?? []).map((row) => row.condition_id)
      ).map(conditionKey),
    ),
  ].filter((id) => /^0x[0-9a-f]{64}$/.test(id) && !owners.has(id) && !checkedArchives.has(id));
  const matchLinks = new Map<string, { id: string; name: string }>();
  for (const [condition, id] of owners) {
    const match = id ? names.get(id) : null;
    if (id)
      matchLinks.set(condition, {
        id,
        name: match ? terminalMatchName(match) : "Partida vinculada",
      });
  }
  const wallets = catalog.isError ? [] : (catalog.data ?? []);
  const walletById = new Map(wallets.map((wallet) => [wallet.id, wallet] as const));
  const largeMatchIds = new Set(
    large.movements.map((movement) => owners.get(movement.conditionId)),
  );
  const movements = large.movements.filter(
    (movement) =>
      (movementKind === "all" || movement.kind === movementKind) &&
      (matchStatus === "all" ||
        names.get(owners.get(movement.conditionId))?.status === matchStatus) &&
      terminalMatchesSearch(
        search,
        movement.conditionId,
        matchLinks.get(movement.conditionId)?.name,
        marketLabels.get(conditionKey(movement.conditionId))?.name,
        largeMovementLabels[movement.kind],
        ...movement.walletIds.flatMap((id) => {
          const wallet = walletById.get(id);
          return [wallet?.address, wallet?.alias];
        }),
      ),
  );
  // A shared link must resolve to the exact saved movement, not just the radar landing.
  // Load enough rows to include its position, then focus it only once (never on every poll).
  useEffect(() => {
    if (!selectedMovementId || !trades.isSuccess || large.error) return;
    const index = movements.findIndex((movement) => movement.id === selectedMovementId);
    if (index === -1) return;
    if (index >= movementLimit) {
      setMovementLimit(index + 1);
      return;
    }
    if (lastFocusedMovement.current === selectedMovementId) return;
    const target = document.getElementById(terminalMovementHash(selectedMovementId));
    if (target) {
      lastFocusedMovement.current = selectedMovementId;
      target.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }
  }, [selectedMovementId, trades.isSuccess, large.error, movements, movementLimit]);

  const validAlerts = (alerts.data?.rows ?? []).filter(
    (row) =>
      !largeScope ||
      (row.wallet_id != null &&
        large.qualifyingPairs.has(largeWalletMarketKey(row.wallet_id, row.condition_id))),
  );
  const derived = aggregateTerminalAnomalies(
    alerts.data?.linkReadFailed
      ? []
      : validAlerts.filter((row) => recordedScore(row.score) != null),
    links,
  ).map((row) => ({ ...row, match: names.get(row.match_id) }));
  const storedIds = new Set((query.data ?? []).map((row) => row.match_id));
  const matchingAlerts = (alerts.data?.rows ?? []).filter((row) => {
    const match = names.get(anomalyMatchId(row, owners));
    return (
      (recordedScore(row.score) == null
        ? preferences.minScore === 0
        : recordedScore(row.score)! >= preferences.minScore) &&
      terminalMatchesSearch(
        search,
        row.condition_id,
        marketLabels.get(conditionKey(row.condition_id))?.name,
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
        (!largeScope || largeMatchIds.has(a.match_id)) &&
        (matchStatus === "all" || a.match?.status === matchStatus) &&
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
  const selected = alerts.data?.rows.find((row) => row.id === selectedId) ?? null;
  const investigationOwners = uniqueConditionLinks(
    links.filter((link) => /^0x[0-9a-f]{64}$/i.test(link.condition_id)),
  );
  const inspectedId = selected ? anomalyMatchId(selected, investigationOwners) : null;
  const inspectedMatch = inspectedId ? names.get(inspectedId) : null;
  const owner = selected ? investigationOwners.get(conditionKey(selected.condition_id)) : undefined;
  const matchState: InvestigationMatchState =
    alerts.isError || alerts.data?.linkReadFailed
      ? "unavailable"
      : selected && (owner === null || (owner && selected.match_id && owner !== selected.match_id))
        ? "conflict"
        : inspectedId && inspectedMatch?.id === inspectedId
          ? "verified"
          : "unlinked";
  useEffect(() => {
    if (!selectedId || !selected || lastFocusedAlert.current === selectedId) return;
    const target = document.getElementById(`alert-${selectedId}`);
    if (!target) return;
    lastFocusedAlert.current = selectedId;
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [selectedId, selected]);

  return (
    <div className="space-y-5">
      <TerminalPageIntro icon={Radar} eyebrow="Entenda o que foge do normal"
        title="Radar de Anomalias"
        description="Ranking das partidas com apostas muito altas de uma vez só e com muita gente comprando o mesmo lado. Clique na partida para ver tudo."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant={scope === "large" ? "default" : "outline"} size="sm"
              onClick={() => { setScope("large"); setSelectedId(null); }}>Movimentos</Button>
            <Button variant={scope === "history" ? "default" : "outline"} size="sm"
              onClick={() => { setScope("history"); setSelectedMovementId(null); }}>Alertas registrados</Button>
          </div>
        }
      />
      <RadarRanking />
      <details className="rounded-2xl border border-border/60 bg-card/40 p-4">
        <summary className="cursor-pointer text-sm font-semibold">Análise técnica: movimentos de US$ 1.000+ e alertas registrados</summary>
        <div className="mt-4 space-y-5">
      <p className="text-xs text-muted-foreground">Um alerta mostra um movimento fora do comum, não uma acusação: compras e vendas podem ter explicação normal.</p>
      <TerminalToolbar
        placeholder="Buscar partida, equipe ou mercado..."
        search={search}
        onSearch={(v) => {
          setSearch(v);
          setLimit(10);
          setAlertLimit(10);
          setMovementLimit(10);
        }}
        refreshing={query.isFetching || alerts.isFetching || (largeScope && trades.isFetching)}
        onRefresh={() => {
          if (!archiveVerification.isPending) {
            setCheckedArchives(new Set());
            archiveVerification.reset();
          }
          void query.refetch();
          void alerts.refetch();
          if (largeScope) {
            void trades.refetch();
            void catalog.refetch();
          }
        }}
      >
        <TerminalSelect
          label="Recorte do radar"
          value={scope}
          onChange={(value) => {
            setScope(value);
            setSelectedId(null);
            setLimit(10);
          }}
        >
          <option value="large">Movimentações relevantes</option>
          <option value="history">Alertas registrados</option>
        </TerminalSelect>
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
        <TerminalSelect
          label="Status da partida"
          value={matchStatus}
          onChange={(value) => {
            setMatchStatus(value);
            setLimit(10);
            setMovementLimit(10);
          }}
        >
          <option value="all">Todas</option>
          <option value="upcoming">Próximas</option>
          <option value="live">Ao vivo</option>
          <option value="finished">Encerradas</option>
        </TerminalSelect>
      </TerminalToolbar>
      {largeScope && (
        <section className="space-y-3">
          <h3 className="font-semibold">Histórico de operações relevantes</h3>
          {selectedMovementId && trades.isSuccess && !large.error &&
            !movements.some((movement) => movement.id === selectedMovementId) && (
              <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                A movimentação compartilhada não está mais na janela de 24h ou está fora do recorte disponível.
                Confira o histórico armazenado para investigar operações anteriores.
                <Button variant="outline" size="sm" className="ml-2"
                  onClick={() => { setPeriod("all"); setSelectedMovementId(null); }}>
                  Abrir histórico
                </Button>
              </div>
            )}
          <div className="flex flex-wrap gap-3">
            <TerminalSelect
              label="Período das operações"
              value={period}
              onChange={(value) => {
                setPeriod(value);
                setMovementLimit(10);
              }}
            >
              <option value="24h">Últimas 24h</option>
              <option value="all">Histórico armazenado</option>
            </TerminalSelect>
            <TerminalSelect
              label="Tipo de movimentação"
              value={movementKind}
              onChange={(value) => {
                setMovementKind(value);
                setMovementLimit(10);
              }}
            >
              <option value="all">Todas</option>
              {tradeKinds.map((kind) => (
                <option key={kind} value={kind}>
                  {largeMovementLabels[kind]}
                </option>
              ))}
            </TerminalSelect>
          </div>
          <p className="text-xs text-muted-foreground">
            Mínimo de {terminalMoney(preferences.minTradeUsd)} por operação individual.
            Operações menores são preservadas para reconstrução, não apresentadas como oportunidades.
          </p>
          <TerminalState
            loading={trades.isPending}
            error={trades.isError}
            empty={false}
            noun="movimentações relevantes"
          />
          {large.error && (
            <p role="alert" className="text-sm text-destructive">
              {large.error}
            </p>
          )}
          {trades.isSuccess && !large.error && (
            <LargeMovementList
              movements={movements.slice(0, movementLimit)}
              timezone={timezone}
              wallets={wallets}
              matches={matchLinks}
              markets={marketLabels}
              trades={trades.data ?? []}
              asOf={trades.dataUpdatedAt}
            />
          )}
          {movements.length > movementLimit && (
            <Button variant="outline" onClick={() => setMovementLimit((n) => n + 10)}>
              Ver mais movimentações
            </Button>
          )}
        </section>
      )}
      <h3 className="font-semibold">Ranking por partida</h3>
      {archiveCandidates.length > 0 && (
        <Button
          variant="outline"
          disabled={archiveVerification.isPending}
          onClick={() =>
            archiveVerification.mutate(archiveCandidates.slice(0, MAX_CLOSED_MARKET_CONDITIONS))
          }
        >
          {archiveVerification.isPending
            ? "Verificando vínculos…"
            : "Verificar vínculos históricos"}
        </Button>
      )}
      {archiveVerification.isError && (
        <p role="alert" className="text-sm text-destructive">
          Falha ao verificar vínculos históricos. Tente novamente.
        </p>
      )}
      {archiveVerification.isSuccess && (
        <p role="status" className="text-sm text-muted-foreground">
          Vínculos confirmados na última consulta: {archiveVerification.data.links.length} de{" "}
          {archiveVerification.data.checkedConditions.length}.
        </p>
      )}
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
        (!largeScope || (trades.isSuccess && !large.error)) &&
        !rows.length && (
          <p className="text-sm text-muted-foreground">
            Não há pontuação por partida nos filtros atuais.{" "}
            {largeScope
              ? "O ranking exige vínculo verificado e evidência suficiente."
              : "Alertas sem vínculo continuam visíveis na lista individual."}
          </p>
        )}
      <div className="grid gap-4">
        {rows.slice(0, limit).map((a, i) => (
          <Card key={a.match_id} className={friendlyCard}>
            <div className="flex items-start justify-between gap-4">
              <MatchLink id={a.match_id}>
                #{i + 1} · <span>{terminalMatchName(a.match)}</span>
              </MatchLink>
              <span className="rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-xs font-semibold">{scoreIntensity(terminalNumber(a.score)).label}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {[
                a.match?.tournament_name,
                a.match?.format,
                a.match?.status ? terminalStatus(a.match.status) : null,
                a.match?.scheduled_at ? terminalDate(a.match.scheduled_at, timezone) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              {a.calculated_at && <> · Atualizado em {terminalDate(a.calculated_at, timezone)}</>}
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
      {!largeScope && (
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
          {selectedId && (
            <div id={`alert-${selectedId}`} className="scroll-mt-24 rounded-lg ring-offset-background target:ring-2 target:ring-zinc-400">
              <AnomalyInvestigation
              recordId={selectedId}
              alert={selected}
              match={
                inspectedId && inspectedMatch
                  ? { id: inspectedId, name: terminalMatchName(inspectedMatch) }
                  : null
              }
              matchState={matchState}
              sourceUnavailable={alerts.isError || !selected}
              limited={alerts.data?.limited === true}
              timezone={timezone}
              marketName={selected ? marketLabels.get(conditionKey(selected.condition_id))?.name ?? null : null}
              marketOutcomes={selected ? marketLabels.get(conditionKey(selected.condition_id))?.outcomes ?? null : null}
              onClose={() => {
                document.getElementById(`investigate-${selectedId}`)?.focus();
                setSelectedId(null);
              }}
              />
            </div>
          )}
          {matchingAlerts.slice(0, alertLimit).map((alert) => {
            const matchId = anomalyMatchId(alert, owners);
            const match = names.get(matchId);
            const market = marketLabels.get(conditionKey(alert.condition_id));
            const evidence =
              alert.details && typeof alert.details === "object" && !Array.isArray(alert.details)
                ? (alert.details as Record<string, unknown>)
                : null;
            const count = terminalNumber(evidence?.tradeCount);
            const volume = terminalNumber(evidence?.totalVolume);
            const first = typeof evidence?.firstTradeAt === "string" ? evidence.firstTradeAt : null;
            const last = typeof evidence?.lastTradeAt === "string" ? evidence.lastTradeAt : null;
            return (
              <Card key={alert.id} className={`${friendlyCard} space-y-3 text-sm`}>
                <div className="flex flex-wrap justify-between gap-2">
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sky-300">Fato registrado</p>
                    <h4 className="text-lg font-bold leading-snug">{terminalAlertTitle(alert)}</h4>
                  </div>
                  <span className="rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-1.5 text-xs font-semibold text-amber-200"
                    title="Intensidade de desvio, não probabilidade de fraude">
                    {scoreIntensity(recordedScore(alert.score)).label}
                  </span>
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
                    <>
                      <MatchLink id={matchId}>{terminalMatchName(match)}</MatchLink>{" "}
                      ·{" "}
                      <Link to="/pro-terminal/integridade/$matchId" params={{ matchId }} className="font-semibold text-primary hover:underline">
                        relatório da partida
                      </Link>
                    </>
                  ) : (
                    "Partida sem vínculo confirmado"
                  )}{" "}
                  ·{" "}
                  <span className="font-mono" title={alert.condition_id}>
                    {terminalShortId(alert.condition_id)}
                  </span>
                </p>
                {market && (
                  <p className="rounded-md border border-border/60 bg-background/60 p-2 text-xs">
                    <span className="block text-xs text-muted-foreground">{recordedMarketKind(market.name)}</span>
                    <span className="mt-1 block font-semibold">Mercado: {market.name}</span>
                    {market.outcomes && (
                      <span className="block text-muted-foreground">
                        Resultados: {market.outcomes[0]} / {market.outcomes[1]}
                      </span>
                    )}
                  </p>
                )}
                {(count != null || volume != null || first || last) && (
                  <dl className="grid gap-2 border-t pt-2 sm:grid-cols-3 text-xs">
                    <div>
                      <dt>Operações na janela</dt>
                      <dd>{count ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Volume observado</dt>
                      <dd>{terminalMoney(volume)}</dd>
                    </div>
                    <div>
                      <dt>Janela da evidência</dt>
                      <dd>
                        {terminalDate(first, timezone)} a {terminalDate(last, timezone)}
                      </dd>
                    </div>
                  </dl>
                )}
                <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
                  <Button id={`investigate-${alert.id}`} variant="default" size="sm"
                    aria-label={`Investigar registro ${alert.id}`} onClick={() => setSelectedId(alert.id)}>
                    Entender este alerta <ArrowUpRight className="ml-1 size-3.5"/>
                  </Button>
                  <Link to="/pro-terminal/market-flow" hash={`market-${alert.condition_id}`}
                    className={friendlyAction}>Ver mercado</Link>
                  {alert.wallet && <WalletLink address={alert.wallet.address}>Abrir perfil da carteira</WalletLink>}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Pontuação interna: {recordedScore(alert.score) ?? "indisponível"}/100.
                  Não comprova intenção, lucro ou resultado futuro.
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
      )}
        </div>
      </details>
    </div>
  );
}
