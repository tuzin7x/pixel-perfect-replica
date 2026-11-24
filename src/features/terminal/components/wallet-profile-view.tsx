import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Wallet, Search, ArrowUpDown } from "lucide-react";
import { recordedAction, recordedActionExplanation } from "@/features/terminal/lib/terminal-friendly-copy";
import { TerminalPageIntro, TerminalExplain, friendlyCard, friendlyAction, friendlySubcard } from "./terminal-friendly";
import { parseTerminalDeepLink } from "@/features/terminal/lib/terminal-deep-links";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { addWatchedTerminalWallet, readTerminalMarketIdentities } from "@/lib/pro-terminal.functions";
import { useMutation } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart3, Users, TrendingUp, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  terminalKeys,
  terminalMoney,
  terminalMatchesSearch,
  terminalPercent,
  terminalNumber,
  terminalWalletName,
  terminalShortId,
  terminalTradeValue,
  terminalWalletVolumes,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { MatchLink, TerminalSelect, terminalDate, terminalMatchName } from "./terminal-shared";
import {
  readRecentWalletTrades,
  readWalletDetail,
  readWalletLedger,
} from "@/lib/pro-terminal-readers";

import {
  reconcileWalletTrades,
  type WalletObservedStep,
  type WalletReconciliation,
} from "@/features/terminal/lib/wallet-reconciliation";
import { useTerminalLargeMovements } from "@/lib/use-terminal-large-movements";
import { LargeMovementList } from "./large-movement-list";
import { WalletCurrentHoldings } from "./wallet-current-holdings";
import { WalletNetworkSection, WalletSummary } from "./wallet-summary";
import { MarkSuspiciousButton } from "./match-bettors-panel";
import { WalletSuspicionHistory } from "./wallet-suspicion-history";

interface WalletProfileViewProps {
  address: string;
}

/**
 * Wallet Profile View - Detailed analytics for a wallet
 * Uses real data from the database
 */
/** Wallet → follow → copytrade simulation, in one place (7x NEXT journey). Never sends an order. */
function FollowWalletActions({ address }: { address: string }) {
  const follow = useServerFn(addWatchedTerminalWallet);
  const m = useMutation({ mutationFn: () => follow({ data: { address } }) });
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Acompanhar esta carteira">
      <Button type="button" onClick={() => m.mutate()} disabled={m.isPending || m.isSuccess}>
        {m.isSuccess ? "Seguindo" : m.isPending ? "Salvando…" : "Seguir carteira"}
      </Button>
      <MarkSuspiciousButton address={address} />
      <Link to="/operacoes/copytrade" className={friendlyAction}>Simular copytrade <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      {m.isError && <span role="alert" className="text-sm text-red-300">{(m.error as Error).message}</span>}
      <span className="text-xs text-muted-foreground">Seguir só observa e simula; nenhuma ordem é enviada. Marcada ou seguida, ela gera aviso quando entrar ou sair de um jogo.</span>
    </div>
  );
}

export function WalletProfileView({ address }: WalletProfileViewProps) {
  const currentHash = useLocation({ select: (location) => location.hash });
  const [tab, setTab] = useState("positions");
  const [linkedTradeId, setLinkedTradeId] = useState<string | null>(null);
  const lastFocusedTrade = useRef<string | null>(null);
  const { polling, timezone, preferences } = useTerminalPreferences();
  const query = useQuery({
    queryKey: terminalKeys.wallet(address),
    queryFn: ({ signal }) => readWalletDetail(supabase, address, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });

  const loaded = query.data ?? { wallet: null, trades: [], openPositions: [] };
  const wallet = loaded.wallet;
  const trades = loaded.trades;
  const openPositions = loaded.openPositions;

  // TanStack Router changes hashes via history navigation, which need not
  // dispatch a native hashchange event when the profile stays mounted.
  useEffect(() => {
    const link = parseTerminalDeepLink(currentHash);
    if (link?.kind !== "trade") return;
    setLinkedTradeId(link.id);
    setTab("trades");
  }, [address, currentHash]);

  useEffect(() => {
    if (!linkedTradeId || !query.isSuccess || lastFocusedTrade.current === linkedTradeId) return;
    if (!trades.some((trade) => trade.id === linkedTradeId)) return;
    const target = document.getElementById(`trade-${linkedTradeId}`);
    if (!target) return;
    lastFocusedTrade.current = linkedTradeId;
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [linkedTradeId, query.isSuccess, trades, tab]);

  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const ledger = useQuery({
    queryKey: [...terminalKeys.all, "reconciliation", wallet?.id],
    enabled: !!wallet && (tab === "positions" || tab === "analysis"),
    queryFn: async ({ signal }) => {
      const asOf = new Date().toISOString();
      const rows = await readWalletLedger(supabase, wallet!.id, asOf, signal);
      return {
        result: reconcileWalletTrades({ walletId: wallet!.id, trades: rows, asOf }),
        rows,
        asOf: Date.parse(asOf),
      };
    },
    staleTime: 60_000,
  });
  const movementAnalysis = useTerminalLargeMovements(
    tab === "positions" && !ledger.isError ? ledger.data?.rows : undefined,
    ledger.data?.asOf ?? 0,
    preferences.minTradeUsd,
  );
  const switches = movementAnalysis.movements.filter((event) => event.kind === "side-switch");

  if (query.isLoading) {
    return (
      <div className="space-y-6">
        <div className="text-center py-8">
          <p className="text-muted-foreground">Carregando dados da carteira...</p>
        </div>
      </div>
    );
  }

  if (query.isError || !wallet) {
    return (
      <div className="space-y-6">
        <Card className="p-4">
          <p role={query.isError ? "alert" : undefined}>
            {query.isError ? "Não foi possível carregar a carteira." : "Carteira não encontrada."}
          </p>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Tentar novamente
          </Button>
        </Card>
      </div>
    );
  }

  const analytics = wallet.analytics;
  const volumes = terminalWalletVolumes(recent.data ?? []);
  const volume =
    recent.data && !recent.isError
      ? (volumes.get(wallet.id) ?? (volumes.has(wallet.id) ? null : 0))
      : null;
  const reconciled = ledger.isError ? undefined : ledger.data?.result;
  // The selector is scoped to this wallet's already observed markets only.
  // The API is not contacted until the user requests one condition.
  const positionMarketIds: string[] = [...new Set<string>([
    ...trades.map((trade: { condition_id?: string }) => trade.condition_id ?? ""),
    ...(ledger.data?.rows ?? []).map((trade) => trade.condition_id),
  ])].filter((id) => /^0x[0-9a-f]{64}$/i.test(id)).slice(0, 60);

  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Perfil de uma carteira observada" title="Entenda a atividade desta carteira"
        icon={Wallet}
        description="Explore cada compra e venda, os mercados negociados e as posições que conseguimos reconstruir. Operações observadas não são o saldo completo da conta."
      />
      <FollowWalletActions address={address} />
      <WalletSuspicionHistory address={address} />
      <Button
        variant="outline"
        disabled={query.isFetching || recent.isFetching || ledger.isFetching}
        onClick={() => {
          void query.refetch();
          void recent.refetch();
          if (tab === "positions" || tab === "analysis") void ledger.refetch();
        }}
      >
        Atualizar
      </Button>
      {/* Wallet Header */}
      <Card className="rounded-2xl border-border/70 bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1">
            <h2 className="text-xl font-bold mb-1">{terminalWalletName(wallet)}</h2>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge
                variant={wallet.source === "manual" ? "default" : "secondary"}
                className="text-xs"
              >
                {wallet.source === "manual"
                  ? "Manual"
                  : wallet.source === "discovered"
                    ? "Descoberta em mercado CS2"
                    : "Auto-descoberto"}
              </Badge>
              <details className="rounded-md bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
                <summary className="cursor-pointer">Ver endereço da carteira</summary>
                <p className="mt-2 break-all font-mono">{wallet.address}</p>
              </details>
            </div>
            <div className="text-xs text-muted-foreground">
              Primeira observação:{" "}
              {wallet.first_observed_at ? terminalDate(wallet.first_observed_at, timezone) : "—"} |
              Última negociação:{" "}
              {wallet.last_activity_at ? terminalDate(wallet.last_activity_at, timezone) : "—"}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold">{terminalMoney(reconciled?.realizedPnlNetUsd)}</div>
            <span className="text-xs text-muted-foreground">Resultado realizado reconstruído no recorte</span>
          </div>
        </div>
      </Card>

      <WalletSummary address={address} trades={trades} reconciled={reconciled} timezone={timezone} />
      <WalletNetworkSection address={address} />
      <TerminalExplain title="O que estes números não mostram">
        Resultados e posições são calculados sobre operações capturadas, não sobre toda a blockchain.
        Depósitos, transferências, posições anteriores e mercados não observados podem estar ausentes.
        Use “Ver operações” para conferir o registro que sustenta cada movimentação.
      </TerminalExplain>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          title="Negociações acumuladas"
          value={String(analytics?.total_trades ?? "—")}
          change={`Compras: ${analytics?.total_buys ?? "—"} · Vendas: ${analytics?.total_sells ?? "—"}`}
        />
        <StatCard
          title="Volume registrado (24h)"
          value={terminalMoney(volume)}
          change="Compras + vendas, mesmo período do painel"
        />
      </div>
      {recent.isError && <p role="alert">Não foi possível ler o volume das últimas 24h.</p>}
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="positions">
            <TrendingUp className="mr-2 size-4" />
            Posições
          </TabsTrigger>
          <TabsTrigger value="trades">
            <History className="mr-2 size-4" />
            Atividade
          </TabsTrigger>
          <TabsTrigger value="markets">
            <Users className="mr-2 size-4" />
            Mercados
          </TabsTrigger>
          <TabsTrigger value="analysis">
            <BarChart3 className="mr-2 size-4" />
            Análise
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trades" className="mt-4">
          <p className="mb-3 text-sm text-muted-foreground">Cada linha conta uma ação que a carteira realizou. A lista contém até 100 operações mais recentes.</p>
          {linkedTradeId && !trades.some((trade) => trade.id === linkedTradeId) && (
            <p role="status" className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
              A operação compartilhada não está entre as 100 negociações recentes desta carteira.
              O registro pode ser mais antigo ou estar indisponível neste recorte.
            </p>
          )}
          <TradesTab trades={trades} timezone={timezone} asOf={query.dataUpdatedAt} />
        </TabsContent>

        <TabsContent value="positions" className="mt-4">
          <ReconciliationState loading={ledger.isPending} failed={ledger.isError} />
          <WalletCurrentHoldings
            wallet={wallet.address}
            conditions={positionMarketIds}
            timezone={timezone}
          />
          {reconciled && <PositionsTab result={reconciled} timezone={timezone} />}
          {movementAnalysis.error && <p role="alert">{movementAnalysis.error}</p>}
          {!!switches.length && (
            <section className="mt-4 space-y-2">
              <h3 className="font-semibold">Vendas seguidas de compras do outro lado</h3>
              <LargeMovementList movements={switches} timezone={timezone} wallets={[wallet]} />
            </section>
          )}
          {!!openPositions.length && <RecordedPositions positions={openPositions} />}
        </TabsContent>

        <TabsContent value="markets" className="mt-4">
          <MarketsTab trades={trades} />
        </TabsContent>

        <TabsContent value="analysis" className="mt-4">
          <ReconciliationState loading={ledger.isPending} failed={ledger.isError} />
          {reconciled && <AnalysisTab result={reconciled} timezone={timezone} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ title, value, change }: { title: string; value: string; change?: string }) {
  return (
    <Card className="p-4">
      <div>
        <p className="text-xs text-muted-foreground">{title}</p>
      </div>
      <div className="flex items-baseline gap-2">
        <p className="text-2xl font-bold">{value}</p>
        {change && <p className="text-xs text-muted-foreground">{change}</p>}
      </div>
    </Card>
  );
}

function TradesTab({ trades, timezone, asOf }: { trades: any[]; timezone: string; asOf: number }) {
  const [direction, setDirection] = useState("all");
  const [range, setRange] = useState("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "value">("recent");
  const duration = range === "24h" ? 86_400_000 : range === "week" ? 7 * 86_400_000 : Infinity;
  const filtered = trades.filter((trade) =>
    (direction === "all" || trade.side === direction) &&
    (range === "all" || (Date.parse(trade.timestamp) >= asOf - duration &&
      Date.parse(trade.timestamp) <= asOf)) &&
    terminalMatchesSearch(search, trade.outcome, trade.condition_id, terminalMatchName(trade.match)),
  ).sort((a, b) => sortBy === "value"
    ? (terminalTradeValue(b) ?? -1) - (terminalTradeValue(a) ?? -1)
    : Date.parse(b.timestamp) - Date.parse(a.timestamp));

  return (
    <section className="space-y-3" aria-label="Atividade registrada da carteira">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold tracking-tight">Atividade</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Compras e vendas reais deste recorte, até 100 operações recentes.
          </p>
        </div>
        <span className="rounded-full border border-border/70 px-3 py-1 text-xs text-muted-foreground">
          {filtered.length} operações
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Buscar mercado ou resultado</span>
          <Input aria-label="Buscar mercado ou resultado"
            placeholder="Buscar mercado ou resultado..."
            value={search} onChange={(event) => setSearch(event.target.value)}
            className="h-10 rounded-xl border-border/70 bg-background pl-9" />
        </label>
        <TerminalSelect label="Operação" value={direction} onChange={setDirection}>
          <option value="all">Todas</option>
          <option value="BUY">Compras</option>
          <option value="SELL">Vendas</option>
        </TerminalSelect>
        <TerminalSelect label="Período da carteira" value={range} onChange={setRange}>
          <option value="all">Recorte inteiro</option>
          <option value="24h">Últimas 24h</option>
          <option value="week">Últimos 7 dias</option>
        </TerminalSelect>
        <label className="flex h-10 items-center gap-2 rounded-xl border border-border/70 px-3">
          <ArrowUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Ordenar operações</span>
          <select value={sortBy} onChange={event => setSortBy(event.target.value as typeof sortBy)}
            className="bg-transparent text-xs font-semibold outline-none">
            <option value="recent">Recentes</option>
            <option value="value">Maior valor</option>
          </select>
        </label>
      </div>
      {trades.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/70 p-5 text-sm text-muted-foreground">
          Nenhuma operação registrada para esta carteira.
        </p>
      ) : !filtered.length ? (
        <p className="rounded-xl border border-dashed border-border/70 p-5 text-sm text-muted-foreground">
          Nenhuma operação encontrada. Ajuste a busca ou os filtros.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1fr)_105px_125px] gap-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>Mercado / ação</span><span className="text-right">Preço</span>
            <span className="text-right">Valor</span>
          </div>
          {filtered.map((trade: any) => {
            const amount = terminalTradeValue(trade);
            const price = terminalNumber(trade.price);
            const validPrice = price != null && price >= 0 && price <= 1;
            const buying = trade.side === "BUY";
            return (
              <article key={trade.id} id={`trade-${trade.id}`}
                className="scroll-mt-24 rounded-xl border border-border/50 bg-card/80 px-4 py-3 shadow-sm transition-colors hover:bg-muted/30 target:border-sky-400">
                <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[minmax(0,1fr)_105px_125px]">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${buying
                      ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"}`}>
                      <History className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-semibold" title={trade.condition_id}>
                        {trade.match?.id
                          ? <MatchLink id={trade.match.id}>{terminalMatchName(trade.match)}</MatchLink>
                          : `Mercado ${terminalShortId(trade.condition_id)}`}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${buying
                          ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"}`}>
                          {buying ? "Comprou" : "Vendeu"} {trade.outcome || "resultado não informado"}
                        </span>
                        <span className="text-xs text-muted-foreground">{terminalDate(trade.timestamp, timezone)}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{recordedAction(trade.side, trade.outcome)}</p>
                    </div>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-sm font-semibold tabular-nums">
                      {validPrice ? `${(price * 100).toFixed(1)}¢` : "—"}
                    </p>
                    <span className="text-[11px] text-muted-foreground md:hidden">Preço executado</span>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-base font-bold tabular-nums">{terminalMoney(amount)}</p>
                    <span className="text-[11px] text-muted-foreground">Valor executado</span>
                  </div>
                </div>
                <details className="mt-3 border-t border-border/50 pt-2 text-xs">
                  <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                    Ver transação e evidências
                  </summary>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <span className="text-muted-foreground">{recordedActionExplanation(trade.side)}</span>
                    {trade.match?.id && (
                      <MatchLink id={trade.match.id}>Ver partida vinculada</MatchLink>
                    )}
                    <Link to="/pro-terminal/market-flow" hash={`market-${trade.condition_id}`}
                      className={friendlyAction}>
                      Ver fluxo do mercado <ArrowRight className="size-3.5" />
                    </Link>
                    {typeof trade.transaction_hash === "string" && /^0x[0-9a-f]{64}$/i.test(trade.transaction_hash) && (
                      <a href={`https://polygonscan.com/tx/${trade.transaction_hash}`}
                        target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">
                        Conferir transação na Polygon
                      </a>
                    )}
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ReconciliationState({ loading, failed }: { loading: boolean; failed: boolean }) {
  if (failed)
    return (
      <p role="alert">
        Não foi possível ler todas as operações armazenadas. Atualize para tentar novamente.
      </p>
    );
  return loading ? <p role="status">Carregando histórico registrado…</p> : null;
}

function PositionsTab({ result, timezone }: { result: WalletReconciliation; timezone: string }) {
  const [search, setSearch] = useState("");
  const [holdingFilter, setHoldingFilter] = useState<"with-shares" | "zero" | "all">("with-shares");
  const [sortBy, setSortBy] = useState<"recent" | "shares" | "name">("recent");
  const identityReader = useServerFn(readTerminalMarketIdentities);
  const conditions = [...new Set(result.positions.map(p => p.conditionId.toLowerCase()))]
    .filter(id => /^0x[0-9a-f]{64}$/.test(id)).slice(0, 20);
  const identities = useQuery({
    queryKey: ["pro-terminal", "wallet-position-market-identities", ...conditions],
    queryFn: () => identityReader({ data: { conditionIds: conditions } }),
    enabled: conditions.length > 0,
    staleTime: 120_000,
    retry: false,
  });
  const marketNames = new Map((identities.data ?? []).map(m =>
    [m.conditionId, m.question || m.eventTitle] as const));
  const rows = result.positions.filter((position) => {
    const quantity = position.observedNetShares;
    const eligible = holdingFilter === "all" ||
      (holdingFilter === "with-shares" && quantity != null && quantity > 0) ||
      (holdingFilter === "zero" && quantity != null && quantity <= 0);
    return eligible && terminalMatchesSearch(search, position.outcome, position.conditionId,
      marketNames.get(position.conditionId.toLowerCase()));
  }).sort((a, b) => {
    if (sortBy === "shares")
      return (b.observedNetShares ?? Number.NEGATIVE_INFINITY) -
        (a.observedNetShares ?? Number.NEGATIVE_INFINITY);
    if (sortBy === "name") return (a.outcome || "").localeCompare(b.outcome || "");
    return Date.parse(b.lastEventAt ?? b.firstTradeAt ?? "") -
      Date.parse(a.lastEventAt ?? a.firstTradeAt ?? "") || a.conditionId.localeCompare(b.conditionId);
  });

  return (
    <section className="space-y-4" aria-label="Posições observadas da carteira">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold tracking-tight">Posições</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Compras menos vendas registradas. Não representa o saldo oficial da carteira.
          </p>
        </div>
        <span className="rounded-full border border-border/70 px-3 py-1 text-xs text-muted-foreground">
          {rows.length} mercados neste filtro
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-border/70 bg-background/50 p-1" role="group" aria-label="Filtrar posições observadas">
          {([
            ["with-shares", "Com cotas"],
            ["zero", "Sem cotas"],
            ["all", "Todas"],
          ] as const).map(([key, label]) => (
            <button type="button" key={key} onClick={() => setHoldingFilter(key)}
              aria-pressed={holdingFilter === key}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${holdingFilter === key
                ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Buscar posições</span>
          <Input value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Buscar posições ou mercados"
            className="h-10 rounded-xl border-border/70 bg-background pl-9" />
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-border/70 px-3">
          <ArrowUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Ordenar posições</span>
          <select value={sortBy} onChange={event => setSortBy(event.target.value as typeof sortBy)}
            className="h-10 bg-transparent text-xs font-semibold outline-none">
            <option value="recent">Recentes</option>
            <option value="shares">Cotas</option>
            <option value="name">Mercado A–Z</option>
          </select>
        </label>
      </div>
      {identities.isError && (
        <p role="status" className="text-xs text-amber-300">
          Não foi possível carregar os nomes da Gamma. Os identificadores dos mercados continuam disponíveis.
        </p>
      )}
      {result.positions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/70 p-5 text-sm text-muted-foreground">
          Nenhuma posição reconstruível com as operações registradas.
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/70 p-5 text-sm text-muted-foreground">
          Nenhuma posição corresponde a este filtro. Experimente “Todas”.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1fr)_100px_110px_120px] gap-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>Mercado / resultado</span>
            <span className="text-right">Cotas</span>
            <span className="text-right">Preço médio</span>
            <span className="text-right">Valor atual</span>
          </div>
          {rows.slice(0, 100).map((position) => {
            const average = position.quantity != null && position.quantity > 0 &&
              position.grossCostBasisUsd != null && result.inventoryReconciled
                ? position.grossCostBasisUsd / position.quantity : null;
            return (
              <article key={`${position.conditionId}:${position.tokenId}:${position.outcomeIndex}`}
                className="rounded-xl border border-border/50 bg-card/80 px-4 py-3 shadow-sm transition-colors hover:bg-muted/30">
                <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[minmax(0,1fr)_100px_110px_120px]">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-300">
                      <Wallet className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold" title={position.conditionId}>
                        {marketNames.get(position.conditionId.toLowerCase()) ||
                          `Mercado ${terminalShortId(position.conditionId)}`}
                      </h4>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-sky-500/10 px-2 py-0.5 text-xs font-semibold text-sky-300">
                          {position.outcome || `Resultado ${position.outcomeIndex}`}
                        </span>
                        <span className="text-xs text-muted-foreground" title="Quantidade líquida registrada, não inventário oficial">
                          Variação observada: {position.observedNetShares?.toLocaleString("pt-BR") ?? "—"} cotas
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-sm font-semibold tabular-nums">{position.observedNetShares?.toLocaleString("pt-BR") ?? "—"}</p>
                    <p className="text-[11px] text-muted-foreground md:hidden">Cotas observadas</p>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-sm font-semibold tabular-nums">{average != null && Number.isFinite(average)
                      ? `${(average * 100).toFixed(1)}¢` : "—"}</p>
                    <p className="text-[11px] text-muted-foreground">{average == null ? "Não verificado" : "Custo conciliado"}</p>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-sm font-semibold text-muted-foreground">—</p>
                    <p className="text-[11px] text-muted-foreground">Cotação não consultada</p>
                  </div>
                </div>
                <details className="mt-3 border-t border-border/50 pt-2 text-xs text-muted-foreground">
                  <summary className="cursor-pointer font-medium text-foreground hover:text-sky-300">
                    Ver histórico e evidências
                  </summary>
                  <div className="mt-3 space-y-2">
                    <p>Custo de aquisição restante: {terminalMoney(position.grossCostBasisUsd)}.
                      Posição conciliada: {position.quantity?.toLocaleString("pt-BR") ?? "—"}.
                    </p>
                    <Link to="/pro-terminal/market-flow" hash={`market-${position.conditionId}`}
                      className="inline-flex items-center gap-1 text-sky-300 hover:underline">
                      Ver mercado <ArrowRight className="size-3" aria-hidden="true" />
                    </Link>
                    {!!position.observedTimeline.length && (
                      <ObservedPositionTimeline rows={position.observedTimeline} timezone={timezone} />
                    )}
                  </div>
                </details>
              </article>
            );
          })}
          {rows.length > 100 && (
            <p className="text-xs text-muted-foreground">Exibindo 100 de {rows.length} posições filtradas.</p>
          )}
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        O valor atual e o lucro/prejuízo só aparecerão quando houver cotação verificável e histórico
        conciliado. Os filtros “Com cotas” e “Sem cotas” descrevem apenas as operações observadas.
      </p>
    </section>
  );
}

function ObservedPositionTimeline({
  rows,
  timezone,
}: {
  rows: WalletObservedStep[];
  timezone: string;
}) {
  const [limit, setLimit] = useState(20);
  const shares = (value: number | null) => value?.toLocaleString("pt-BR") ?? "—";
  return (
    <details className="border-t pt-2">
      <summary className="cursor-pointer font-medium">Histórico de compras e vendas</summary>
      <ol className="mt-2 space-y-2 text-xs">
        {rows.slice(-limit).map((step, index) => (
          <li key={`${step.at}:${rows.length - Math.min(limit, rows.length) + index}`}>
            <p>{terminalDate(step.at, timezone)}</p>
            {(step.buyShares == null || step.buyShares > 0) && (
              <p>
                Compra de {shares(step.buyShares)} cotas · {terminalMoney(step.buyUsd)}
              </p>
            )}
            {(step.sellShares == null || step.sellShares > 0) && (
              <p>
                Venda de {shares(step.sellShares)} cotas · {terminalMoney(step.sellUsd)}
              </p>
            )}
            <p>Variação acumulada no recorte de {shares(step.cumulativeShares)} cotas.</p>
            {step.order === "grouped" && (
              <p>{step.tradeCount} operações no mesmo instante, sem ordem comprovada.</p>
            )}
            {!!step.transactionHashes.length && (
              <details className="mt-1">
                <summary className="cursor-pointer">Transações da operação</summary>
                <ul className="break-all font-mono">
                  {step.transactionHashes.map((hash) => (
                    <li key={hash}>
                      <a
                        className="underline"
                        href={`https://polygonscan.com/tx/${hash}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {hash}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ol>
      {rows.length > limit && (
        <Button variant="outline" size="sm" className="mt-2" onClick={() => setLimit(limit + 20)}>
          Ver operações anteriores
        </Button>
      )}
    </details>
  );
}

function RecordedPositions({
  positions,
}: {
  positions: { id: string; outcome: string; size: number }[];
}) {
  return (
    <Card className="mt-4 space-y-2 p-4 text-sm">
      <h3 className="font-semibold">Posições salvas</h3>
      <p className="text-xs text-muted-foreground">
        Registros existentes, exibidos separadamente da conciliação.
      </p>
      {positions.map((p) => (
        <p key={p.id}>
          {p.outcome} · {p.size} cotas
        </p>
      ))}
    </Card>
  );
}

function MarketsTab({ trades }: { trades: any[] }) {
  // Agrupa trades por market (condition_id)
  const marketMap = new Map<
    string,
    { conditionId: string; trades: any[]; totalVolume: number | null }
  >();

  trades.forEach((trade: any) => {
    const cid = trade.condition_id;
    if (!cid) return;
    if (!marketMap.has(cid)) {
      marketMap.set(cid, { conditionId: cid, trades: [], totalVolume: 0 });
    }
    const m = marketMap.get(cid)!;
    m.trades.push(trade);
    const amount = terminalTradeValue(trade);
    m.totalVolume = amount == null || m.totalVolume == null ? null : m.totalVolume + amount;
  });

  if (marketMap.size === 0) {
    return (
      <Card className="p-4">
        <p className="text-muted-foreground">Nenhum mercado negociado.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-xs text-muted-foreground">
        Recorte das 100 negociações mais recentes. Valores brutos de compras e vendas.
      </p>
      {Array.from(marketMap.values()).map((market) => (
        <Card key={market.conditionId} className="rounded-xl border-border/70 bg-card p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold">
                {market.trades[0]?.match?.id
                  ? terminalMatchName(market.trades[0].match)
                  : "Mercado ainda sem partida verificada"}
              </p>
              <p className="text-xs text-muted-foreground">
                Resultado(s) observados: {[...new Set(market.trades.map(t => t.outcome).filter(Boolean))].join(" / ") || "não identificados"}
              </p>
              <p className="text-xs text-muted-foreground">
                {market.trades.length} operações · Volume observado: {terminalMoney(market.totalVolume)}
              </p>
            </div>
            <Link to="/pro-terminal/market-flow" hash={`market-${market.conditionId}`}
              className={friendlyAction}>Ver mercado <ArrowRight className="size-3.5"/></Link>
          </div>
        </Card>
      ))}
    </div>
  );
}

function AnalysisTab({ result, timezone }: { result: WalletReconciliation; timezone: string }) {
  const { performance } = result;
  return (
    <Card className="space-y-4 p-4">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <p className="text-sm text-muted-foreground">Resultado realizado</p>
          <p className="text-xl font-bold">{terminalMoney(result.realizedPnlGrossUsd)}</p>
          <p className="text-xs">Bruto</p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Resultado realizado líquido</p>
          <p className="text-xl font-bold">{terminalMoney(result.realizedPnlNetUsd)}</p>
          <p className="text-xs">Após taxas verificadas</p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Resultado não realizado</p>
          <p className="text-xl font-bold">{terminalMoney(result.unrealizedPnlGrossUsd)}</p>
          <p className="text-xs">Com preço verificado</p>
        </div>
      </div>
      <dl className="grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <div>
          <dt className="text-muted-foreground">ROI líquido realizado</dt>
          <dd>{terminalPercent(performance?.roi)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Custo das cotas baixadas</dt>
          <dd>{terminalMoney(performance?.disposedCostUsd)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Mercados zerados com lucro</dt>
          <dd>
            {terminalPercent(performance?.winRate)}
            {performance && (
              <>
                {" "}
                · {performance.wins} ganhos, {performance.losses} perdas e {performance.breakeven}{" "}
                empates
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Queda máxima do P&L realizado</dt>
          <dd>{terminalMoney(performance?.maxRealizedDrawdownUsd)}</dd>
        </div>
      </dl>
      {performance && (
        <p className="text-xs text-muted-foreground">
          ROI sobre o custo FIFO das cotas vendidas ou resgatadas, incluindo taxas de aquisição. A
          taxa exclui empates e mercados com exposição restante. A queda usa a série realizada em
          USD.
        </p>
      )}
      {!!performance?.realizedTimeline.length && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold">
            Histórico de P&L líquido realizado
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">P&L</th>
                  <th scope="col">Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {performance.realizedTimeline.slice(-20).map((item, index) => (
                  <tr key={`${item.at}:${index}`} className="border-t">
                    <td className="py-1">{terminalDate(item.at, timezone)}</td>
                    <td>{terminalMoney(item.pnlUsd)}</td>
                    <td>{terminalMoney(item.cumulativeUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {result.observations.invalidTrades > 0 && (
        <p className="text-sm text-muted-foreground">
          {result.observations.invalidTrades} registros sem identidade ou dados válidos para a
          conciliação.
        </p>
      )}
      {!result.inventoryReconciled && (
        <p className="text-sm text-muted-foreground">
          P&L indisponível. Faltam evidências de inventário e cobertura integral de operações e
          liquidações.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 text-sm">
        <p>Compras no histórico armazenado: {terminalMoney(result.observations.buyVolumeUsd)}</p>
        <p>Vendas no histórico armazenado: {terminalMoney(result.observations.sellVolumeUsd)}</p>
      </div>
    </Card>
  );
}
