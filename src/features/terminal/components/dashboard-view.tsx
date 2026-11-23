import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  Activity, AlertTriangle, ArrowRight, ArrowUpRight, Clock3, Database,
  Radio, RefreshCw, ShieldAlert, Wallet, Zap,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type {
  readTrackedWallets,
  readRecentWalletTrades,
  readIndividualTerminalAnomalies,
} from "@/lib/pro-terminal-readers";
import {
  terminalKeys, terminalMoney, terminalTradeTotal,
  terminalWalletName, terminalShortId,
} from "@/lib/pro-terminal-view";
import { collectorHealth, elapsedLabel } from "@/features/terminal/lib/terminal-collector-health";
import { terminalAlertTitle } from "@/features/terminal/lib/terminal-anomalies";
import { recordedAction } from "@/features/terminal/lib/terminal-friendly-copy";
import { verifiedConditionMarketLabels, uniqueConditionLinks, conditionKey } from "@/lib/terminal-market-links";
import { TerminalExplain, friendlyAction } from "./terminal-friendly";
import { getTerminalSyncStatus, readTerminalDashboardWallets, readTerminalDashboardTrades, readTerminalDashboardAlerts } from "@/lib/pro-terminal.functions";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { useTerminalLargeMovements, largeMovementLabels } from "@/lib/use-terminal-large-movements";
import { WalletLink, terminalDate } from "./terminal-shared";
import { WalletTradeIntelligence } from "./wallet-trade-intelligence";
import { LivePolymarketSource } from "./live-polymarket-source";
const TerminalLiveQuoteFeed = lazy(() =>
  import("./terminal-live-quote-feed").then(module => ({ default: module.TerminalLiveQuoteFeed })),
);
import { WalletPulseChart } from "@/features/terminal/components/wallet-pulse-chart";
import { relevantTerminalTrades } from "@/features/terminal/lib/terminal-transaction-evidence";

const tileStyle =
  "group block h-full rounded-2xl border border-border/75 bg-card p-4 transition-[border-color,background-color] hover:border-primary/30 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const sectionStyle =
  "rounded-2xl border border-border/75 bg-card p-4 shadow-sm sm:p-5";
const freshStatus: Record<string, string> = {
  live: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  running: "border-sky-500/40 bg-sky-500/10 text-primary",
  degraded: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  stale: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  unknown: "border-border bg-muted/30 text-muted-foreground",
};

function MetricLink({
  to, label, value, detail, icon: Icon,
}: {
  to: "/pro-terminal/wallets" | "/pro-terminal/market-flow" | "/pro-terminal/anomaly";
  label: string;
  value: string | number;
  detail: string;
  icon: typeof Wallet;
}) {
  return (
    <Link to={to} className={tileStyle} aria-label={`${label}: ${value}. Abrir análise`}>
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
        <Icon className="size-4 text-primary" aria-hidden="true" />
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <span className="min-w-0 break-words text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">
          {value}
        </span>
        <ArrowUpRight className="mb-1 size-4 shrink-0 text-primary opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{detail}</p>
    </Link>
  );
}

export function DashboardView() {
  const [showPulse, setShowPulse] = useState(false);
  const [showPublic, setShowPublic] = useState(false);
  const [showQuotes, setShowQuotes] = useState(false);
  const [showCollector, setShowCollector] = useState(false);
  const { polling, timezone, isAdmin, preferences } = useTerminalPreferences();
  const getStatus = useServerFn(getTerminalSyncStatus);
  const getWallets = useServerFn(readTerminalDashboardWallets);
  const getTrades = useServerFn(readTerminalDashboardTrades);
  const getAlerts = useServerFn(readTerminalDashboardAlerts);
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const walletsQuery = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: async () => JSON.parse(await getWallets()) as Awaited<ReturnType<typeof readTrackedWallets>>,
    ...options,
  });
  const alertsQuery = useQuery({
    queryKey: [...terminalKeys.all, "individual-alerts"],
    queryFn: async () => JSON.parse(await getAlerts()) as Awaited<ReturnType<typeof readIndividualTerminalAnomalies>>,
    ...options,
  });
  const tradesQuery = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: async () => JSON.parse(await getTrades()) as Awaited<ReturnType<typeof readRecentWalletTrades>>,
    ...options,
  });
  const syncQuery = useQuery({
    queryKey: [...terminalKeys.all, "sync-status"],
    queryFn: () => getStatus(),
    enabled: isAdmin,
    ...options,
  });

  const wallets = walletsQuery.data ?? [];
  const large = useTerminalLargeMovements(
    tradesQuery.isError ? undefined : tradesQuery.data,
    tradesQuery.dataUpdatedAt,
    preferences.minTradeUsd,
  );
  const individualTrades = relevantTerminalTrades(tradesQuery.data ?? [], tradesQuery.dataUpdatedAt, preferences.minTradeUsd);
  const now = Date.now();
  const health = collectorHealth(syncQuery.isError ? null : syncQuery.data, now);
  const collector = isAdmin && !syncQuery.isError
    ? health
    : { level: "unknown", label: "NÃO VERIFICADO", detail: "Status indisponível nesta sessão." };
  const lastTrade = tradesQuery.data?.reduce<string | null>((latest, trade) => {
    const at = trade.timestamp;
    return !latest || Date.parse(at) > Date.parse(latest) ? at : latest;
  }, null);
  const featured = wallets
    .flatMap((wallet) => {
      const evidence = large.wallets.get(wallet.id);
      return evidence ? [{ wallet, evidence }] : [];
    })
    .sort((a, b) => Date.parse(b.evidence.lastAt) - Date.parse(a.evidence.lastAt));
  const alerts = alertsQuery.data?.rows ?? [];
  const conditionOwners = uniqueConditionLinks(alertsQuery.data?.links ?? []);
  const marketLabels = verifiedConditionMarketLabels(alertsQuery.data?.links ?? [], conditionOwners);
  const recentAlerts = alerts.filter((alert) => {
    const time = Date.parse(alert.detected_at);
    return Number.isFinite(time) && time <= now && time >= now - 24 * 60 * 60_000;
  });
  const failed = walletsQuery.isError || alertsQuery.isError ||
    tradesQuery.isError || (isAdmin && syncQuery.isError);
  const refreshing = walletsQuery.isFetching ||
    alertsQuery.isFetching || tradesQuery.isFetching || syncQuery.isFetching;
  const refresh = () => {
    void walletsQuery.refetch();
    void alertsQuery.refetch();
    void tradesQuery.refetch();
    if (isAdmin) void syncQuery.refetch();
  };
  const errors = syncQuery.data?.metrics.errors;
  const freshness = syncQuery.data?.completed_at ?? syncQuery.data?.created_at;
  const topAlerts = recentAlerts.slice(0, 4);
  const movements = large.movements.slice(0, 4);

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-border/75 bg-card p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-14 -top-16 size-56 rounded-full bg-red-500/[0.05] blur-3xl" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
              <Radio className="size-4" aria-hidden="true" />
              Visão Geral · o que importa agora
            </div>
            <h2 className="text-2xl font-black tracking-tight sm:text-3xl">
              Acompanhe o dinheiro. Entenda os sinais.
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Veja as operações de carteiras relevantes na Polymarket, os mercados envolvidos e os motivos de cada alerta. Comece pelo que aconteceu, depois confira as evidências.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={refresh} variant="outline" size="sm" disabled={refreshing}>
              <RefreshCw className={`mr-2 size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
              Atualizar dados
            </Button>
            <Button asChild size="sm">
              <Link to="/pro-terminal/anomaly">
                Investigar alertas <ArrowRight className="ml-2 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-2 text-xs">
          <span role="status" className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-bold tracking-wide ${freshStatus[collector.level]}`}>
            <span className={`size-2 rounded-full bg-current ${collector.level === "live" ? "animate-pulse" : ""}`} />
            COLETOR {collector.label}
          </span>
          <span className="rounded-full border border-border/70 bg-background/70 px-3 py-1.5 text-muted-foreground">
            Última coleta {elapsedLabel(freshness, now)}
          </span>
          <span className="rounded-full border border-border/70 bg-background/70 px-3 py-1.5 text-muted-foreground">
            Última operação da fonte {tradesQuery.isSuccess ? elapsedLabel(lastTrade, now) : "não verificada"}
          </span>
          <span className="rounded-full border border-border/70 bg-background/70 px-3 py-1.5 text-muted-foreground">
            {polling ? `Tela atualiza a cada ${Math.round(polling / 1000)}s` : "Atualização automática da tela desligada"}
          </span>
        </div>
      </div>

      {failed && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          Parte dos dados não pôde ser carregada. Métricas indisponíveis não representam zero.
        </div>
      )}

      <details
        className="rounded-xl border border-border/70 bg-card/50 p-4"
        onToggle={event => setShowQuotes(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-sm font-semibold">
          Abrir preços CS2 em tempo real · WebSocket público
        </summary>
        {showQuotes && <div className="mt-3"><Suspense fallback={<p className="text-sm text-muted-foreground">Conectando aos mercados…</p>}><TerminalLiveQuoteFeed /></Suspense></div>}
        <p className="mt-2 text-xs text-muted-foreground">
          As cotações usam streaming enquanto a seção estiver aberta.
          O rastreamento de carteiras continua dependente da coleta e não é instantâneo.
        </p>
      </details>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricLink
          to="/pro-terminal/wallets"
          icon={Wallet}
          label="Carteiras relevantes · 24h"
          value={tradesQuery.isSuccess && !large.error ? large.wallets.size : "—"}
          detail={`A partir de ${terminalMoney(preferences.minTradeUsd)} por operação individual. Ver carteiras.`}
        />
        <MetricLink
          to="/pro-terminal/market-flow"
          icon={Activity}
          label="Volume observado · 24h"
          value={tradesQuery.isSuccess ? terminalMoney(terminalTradeTotal(tradesQuery.data ?? [])) : "—"}
          detail={tradesQuery.isSuccess
            ? `${tradesQuery.data.length} operações registradas na janela. Abrir fluxo.`
            : "Volume não verificado. Abrir fluxo."}
        />
        <MetricLink
          to="/pro-terminal/anomaly"
          icon={Zap}
          label="Movimentos relevantes · 24h"
          value={tradesQuery.isSuccess && !large.error ? large.movements.length : "—"}
          detail="Entradas, vendas e concentrações observadas. Não são acusações."
        />
        <MetricLink
          to="/pro-terminal/anomaly"
          icon={ShieldAlert}
          label="Alertas registrados · 24h"
          value={alertsQuery.isSuccess ? recentAlerts.length : "—"}
          detail={alertsQuery.data?.limited
            ? "Amostra limitada aos 200 alertas recentes. Ver radar."
            : "Alertas individuais documentados. Ver evidências."}
        />
      </div>

      <section aria-label="Como ler o monitoramento" className="rounded-xl border border-border/70 bg-card p-4">
        <h3 className="text-sm font-bold">Como interpretar esta tela</h3>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <p><strong className="text-primary">1. Carteiras</strong><span className="mt-1 block text-muted-foreground">Quem movimentou pelo menos {terminalMoney(preferences.minTradeUsd)} no recorte registrado.</span></p>
          <p><strong className="text-primary">2. Movimentos</strong><span className="mt-1 block text-muted-foreground">Compras, vendas e padrões incomuns. Isso não comprova manipulação.</span></p>
          <p><strong className="text-primary">3. Evidências</strong><span className="mt-1 block text-muted-foreground">Abra cada sinal para conferir horário, mercado e transações.</span></p>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">A coleta é parcial e pode atrasar. Não confunda ausência de alerta com ausência de operações.</p>
      </section>
      <nav aria-label="Explorar o Terminal" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {([
          ["/pro-terminal/wallets", "Quem comprou?", "Grandes Carteiras"],
          ["/pro-terminal/anomaly", "O que é incomum?", "Radar"],
          ["/pro-terminal/signals", "Há sinais?", "Signal Center"],
          ["/pro-terminal/market-flow", "Como andou o preço?", "Fluxo de Mercado"],
          ["/pro-terminal/matches", "Quais jogos?", "Partidas"],
        ] as const).map(([to, question, name]) => (
          <Link key={to} to={to} className={friendlyAction+" flex-col items-start gap-1"}>
            <span className="text-[11px] font-medium text-muted-foreground">{question}</span>
            <span>{name} <ArrowUpRight className="ml-1 inline size-3.5"/></span>
          </Link>
        ))}
      </nav>
      <div>
        <h3 className="text-xl font-bold">O que merece atenção agora</h3>
        <p className="text-sm text-muted-foreground">
          Primeiro o que aconteceu; depois as operações e os detalhes técnicos.
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Card className={`${sectionStyle} space-y-4`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Zap className="size-5 text-primary" aria-hidden="true" />
                Alertas para investigar
              </h3>
              <p className="text-xs text-muted-foreground">Eventos registrados com evidências; movimentações observadas aparecem abaixo quando não há alertas recentes.</p>
            </div>
            <Link to="/pro-terminal/anomaly" className="text-xs font-semibold text-primary hover:underline">
              Abrir radar <ArrowUpRight className="inline size-3" aria-hidden="true" />
            </Link>
          </div>
          {alertsQuery.isPending && <p className="text-sm text-muted-foreground">Carregando alertas...</p>}
          {alertsQuery.isSuccess && topAlerts.map((alert) => (
            <div key={alert.id} className="rounded-lg border border-border/70 bg-background/60 p-3 transition-colors hover:border-primary/40">
              <div className="flex items-start justify-between gap-3">
                <Link to="/pro-terminal/anomaly" hash={`alert-${alert.id}`} className="min-w-0 font-semibold hover:text-primary hover:underline">
                  {terminalAlertTitle(alert)}
                  <ArrowUpRight className="ml-1 inline size-3" aria-hidden="true" />
                </Link>
                <span className="shrink-0 rounded-md bg-amber-500/10 px-2 py-1 text-xs font-bold tabular-nums text-amber-300">
                  Score {alert.score}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Clock3 className="size-3" aria-hidden="true" />
                {terminalDate(alert.detected_at, timezone)}
                <span>·</span>
                {alert.wallet?.address ? (
                  <WalletLink address={alert.wallet.address}>
                    {terminalWalletName(alert.wallet)}
                  </WalletLink>
                ) : <span>Carteira não vinculada</span>}
                <span>· {marketLabels.get(conditionKey(alert.condition_id))?.name || `Mercado não identificado (${terminalShortId(alert.condition_id)})`}</span>
              </div>
            </div>
          ))}
          {alertsQuery.isSuccess && !topAlerts.length && (
            <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 p-4">
              <p className="font-semibold">Sem alertas individuais nas últimas 24h</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Isso não significa ausência de negociações. Movimentos relevantes são observações,
                enquanto um alerta precisa cumprir critérios adicionais.
              </p>
              {movements.slice(0, 2).map((movement) => (
                <Link
                  key={movement.id}
                  to="/pro-terminal/anomaly"
                  className="mt-3 flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/80 px-3 py-2 text-sm hover:border-primary/40"
                >
                  <span className="min-w-0 truncate">{largeMovementLabels[movement.kind]}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{terminalMoney(movement.valueUsd)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className={`${sectionStyle} space-y-4`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Wallet className="size-5 text-primary" aria-hidden="true" />
                Carteiras em destaque
              </h3>
              <p className="text-xs text-muted-foreground">Abra o perfil para ver a sequência de operações e as posições observadas.</p>
            </div>
            <Link to="/pro-terminal/wallets" className="text-xs font-semibold text-primary hover:underline">
              Ver todas <ArrowUpRight className="inline size-3" aria-hidden="true" />
            </Link>
          </div>
          {featured.slice(0, 5).map(({ wallet, evidence }, index) => (
            <Link
              key={wallet.id}
              to="/pro-terminal/wallets/$address"
              params={{ address: wallet.address }}
              className="group flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/60 p-3 transition-all hover:border-primary/50 hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                      {(() => {
                        const latest = individualTrades.filter(t => t.wallet_id === wallet.id)
                          .sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
                        return latest ? recordedAction(latest.side, latest.outcome) : "Carteira com movimento relevante";
                      })()}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">{terminalWalletName(wallet)}</p>
                  <p className="text-xs text-muted-foreground">
                    Último movimento {elapsedLabel(evidence.lastAt, now)}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-sm font-bold tabular-nums">
                  {terminalMoney(evidence.largestTradeUsd)}
                </span>
                <ArrowUpRight className="size-4 text-primary opacity-60 group-hover:opacity-100" aria-hidden="true" />
              </div>
            </Link>
          ))}
          {walletsQuery.isSuccess && tradesQuery.isSuccess && !large.error && !featured.length && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Nenhuma carteira acima do critério no recorte carregado.
              <Link to="/pro-terminal/wallets" className="ml-1 text-primary underline">Ver todas as carteiras</Link>.
            </p>
          )}
          {large.error && <p role="alert" className="text-sm text-destructive">{large.error}</p>}
        </Card>
      </div>


      <details className="rounded-xl border border-border/70 bg-card/50 p-4" onToggle={event => setShowPulse(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold">Ver gráfico do volume observado nas últimas 24 horas</summary>
        {showPulse && <div className="mt-4"><WalletPulseChart trades={tradesQuery.data ?? []}
          asOf={tradesQuery.dataUpdatedAt} loading={tradesQuery.isPending}
          errored={tradesQuery.isError} timezone={timezone} /></div>}
      </details>
      <details className="rounded-xl border border-border/70 bg-card/50 p-4" onToggle={event => setShowPublic(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold">Ver consulta direta à Polymarket e diagnósticos técnicos</summary>
        <p className="mt-2 text-xs text-muted-foreground">Consulta pública limitada a mercados selecionados; os resultados não equivalem ao histórico completo.</p>
        <div className="mt-4 space-y-4">
          <div className="space-y-1">
            <h3 className="text-xl font-bold">Operações públicas recentes</h3>
        <p className="text-sm text-muted-foreground">
          Consulta parcial de alguns mercados. Não representa todas as operações do CS2.
        </p>
      </div>
      {showPublic && <LivePolymarketSource timezone={timezone} />}
        </div>
      </details>

      {tradesQuery.isPending && (
        <p role="status" className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">
          Carregando operações registradas para identificar os mercados e resultados...
        </p>
      )}
      {tradesQuery.isSuccess && (
        <WalletTradeIntelligence
          trades={tradesQuery.data}
          wallets={wallets}
          minimumUsd={preferences.minTradeUsd}
          timezone={timezone}
          asOf={tradesQuery.dataUpdatedAt}
        />
      )}

      <details className="rounded-xl border border-border/70 bg-card/50 p-4" onToggle={event => setShowCollector(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold">Saúde do coletor e métricas técnicas</summary>
        {showCollector && <div className="mt-4">
        <Card className={`${sectionStyle} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Database className="size-5 text-primary" aria-hidden="true" />
                Saúde do coletor
              </h3>
              <p className="text-xs text-muted-foreground">{collector.detail}</p>
            </div>
            <span className={`rounded-full border px-3 py-1 text-xs font-bold ${freshStatus[collector.level]}`}>
              {collector.label}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Última conclusão</p>
              <p className="mt-1 text-sm font-semibold">{terminalDate(syncQuery.data?.completed_at, timezone)}</p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Atraso de operações em páginas recentes (p50)</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {syncQuery.data?.latency?.head?.p50 == null
                  ? "Não medido"
                  : `${(syncQuery.data.latency.head.p50 / 1000).toFixed(1)}s`}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {syncQuery.data?.latency?.head?.n ?? "—"} operação(ões) inserida(s) em consultas iniciais. Inclui possíveis atrasos da fonte.
              </p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Atraso da recuperação histórica (p50)</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {syncQuery.data?.latency?.history?.p50 == null
                  ? "Não medido"
                  : `${(syncQuery.data.latency.history.p50 / 1000).toFixed(1)}s`}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Dados antigos recuperados agora não medem a velocidade da detecção atual.
              </p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Consultas à fonte (última rodada)</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{syncQuery.data?.diagnostics?.requestCount ?? "—"}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Recentes: {syncQuery.data?.diagnostics?.headRequests ?? "—"} · Histórico: {syncQuery.data?.diagnostics?.historyRequests ?? "—"}
              </p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Erros registrados (última rodada)</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{errors ?? "—"}</p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Operações realmente gravadas / repetidas ignoradas</p>
              <p className="mt-1 text-sm font-semibold">{syncQuery.data?.metrics.tradesInserted ?? "—"} / {syncQuery.data?.metrics.tradesSkipped ?? "—"}</p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 p-3">
              <p className="text-xs text-muted-foreground">Páginas pendentes / tarefas de histórico</p>
              <p className="mt-1 text-sm font-semibold">{syncQuery.data?.diagnostics?.pendingPages ?? "—"} / {syncQuery.data?.diagnostics?.historyJobs ?? "—"}</p>
            </div>
          </div>
          {(syncQuery.data?.diagnostics?.stalledRuns ?? 0) >= 2 && <p role="alert" className="text-sm font-semibold text-red-300">A coleta rodou {syncQuery.data!.diagnostics.stalledRuns} vezes seguidas com erro e sem gravar operações. Os números desta tela podem estar parados.</p>}
          {syncQuery.data?.diagnostics?.checkpointBytes != null && syncQuery.data.diagnostics.checkpointBytes > 1_500_000 && <p role="alert" className="text-sm text-amber-300">O estado interno da coleta está grande ({Math.round(syncQuery.data.diagnostics.checkpointBytes / 1000)} KB); ele é podado automaticamente, mas convém acompanhar.</p>}
          {!!syncQuery.data?.diagnostics?.recentThrottledRuns && <p role="status" className="text-sm text-muted-foreground">A Polymarket limitou consultas (HTTP 429) em {syncQuery.data.diagnostics.recentThrottledRuns} das últimas 5 execuções. As tentativas foram adiadas; a captura não é integral.</p>}
          {(syncQuery.data?.metrics.crossPageChecked != null ||
            syncQuery.data?.metrics.crossPageCapped != null ||
            syncQuery.data?.metrics.crossPageUnavailable != null) && (
            <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/[0.06] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                Reconstrução entre coletas · última rodada
              </p>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <p className="text-lg font-bold tabular-nums">{syncQuery.data?.metrics.crossPageChecked ?? "—"}</p>
                  <p className="text-muted-foreground">Operações verificadas</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums">{syncQuery.data?.metrics.crossPageCapped ?? "—"}</p>
                  <p className="text-muted-foreground">Fora do limite</p>
                </div>
                <div>
                  <p className="text-lg font-bold tabular-nums">{syncQuery.data?.metrics.crossPageUnavailable ?? "—"}</p>
                  <p className="text-muted-foreground">Não verificadas</p>
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                São operações avaliadas para reconstrução histórica, não a quantidade de
                trocas confirmadas. A falta de alerta não comprova ausência de movimentos.
              </p>
            </div>
          )}
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Rodada recente significa somente coleta concluída. Atraso em operações recuperadas, periodicidade do scheduler e WebSocket de preços são métricas distintas.
            O rastreamento de wallets ainda depende das consultas à API; não é streaming contínuo.
          </p>
          <Link to="/pro-terminal/settings" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
            Configurações do terminal <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Card>
        </div>}
      </details>

    </div>
  );
}
