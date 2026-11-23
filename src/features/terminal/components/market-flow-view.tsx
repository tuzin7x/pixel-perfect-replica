import { LiveTradesFeed } from "./live-trades-feed";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Activity, BarChart3, ArrowRight, Info, TrendingUp, Users } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { readConditionClaims, readFullTerminalTrades, readMatches, readRecentWalletTrades, readTrackedWallets } from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalMoney,
  terminalPercent,
  terminalTradeTotal, terminalTradeValue,
} from "@/lib/pro-terminal-view";
import {
  flowWindowRows,
  marketOutcomeFlows,
  type FlowTrade,
  type FlowWindow,
} from "@/features/terminal/lib/terminal-market-flow";
import { verifyTerminalLinks, readTerminalMatchesForView, readTerminalClaimsForView, readTerminalDashboardWallets, readTerminalDashboardTrades, readTerminalFullTradesForView } from "@/lib/pro-terminal.functions";
import { conditionKey, uniqueConditionLinks } from "@/lib/terminal-market-links";
import { useTerminalInspectedLinks, useVerifiedTerminalLinks } from "./use-verified-terminal-links";
import { terminalShortId } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { recordedAction, recordedMarketKind } from "@/features/terminal/lib/terminal-friendly-copy";
import { MarketPriceTimeline } from "@/features/terminal/components/market-price-timeline";
import {
  TerminalPageIntro, TerminalExplain, TerminalEmpty, friendlyCard, friendlySubcard, friendlyAction,
} from "./terminal-friendly";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  MatchLink,
  terminalMatchName,
  terminalDate,
  WalletLink,
} from "./terminal-shared";

export function MarketFlowView() {
  const currentHash = useLocation({ select: location => location.hash });
  const [search, setSearch] = useState(""),
    [format, setFormat] = useState("all"),
    [window, setWindow] = useState<FlowWindow>("24h"),
    [status, setStatus] = useState<"all" | "upcoming" | "live" | "finished">("all");
  useEffect(() => {
    const match = currentHash.match(/market-(0x[0-9a-f]{64})/i);
    if (match) { setSearch(match[1]!.toLowerCase()); setStatus("all"); }
  }, [currentHash]);
  const { polling, timezone } = useTerminalPreferences();
  const readMatchRows = useServerFn(readTerminalMatchesForView);
  const readWalletRows = useServerFn(readTerminalDashboardWallets);
  const readRecentRows = useServerFn(readTerminalDashboardTrades);
  const readHistoricalRows = useServerFn(readTerminalFullTradesForView);
  const readClaimRows = useServerFn(readTerminalClaimsForView);
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: terminalKeys.matches(status),
    queryFn: async () => JSON.parse(await readMatchRows({ data: { status } })) as Awaited<ReturnType<typeof readMatches>>,
    ...options,
  });
  const catalog = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: async () => JSON.parse(await readWalletRows()) as Awaited<ReturnType<typeof readTrackedWallets>>,
    staleTime: 30_000, refetchInterval: polling, refetchIntervalInBackground: false,
  });
  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: async () => JSON.parse(await readRecentRows()) as Awaited<ReturnType<typeof readRecentWalletTrades>>,
    enabled: window !== "total",
    ...options,
  });
  const historical = useQuery({
    queryKey: [...terminalKeys.all, "trades-all-stored"],
    queryFn: async () => JSON.parse(await readHistoricalRows({ data: { asOf: new Date().toISOString() } })) as Awaited<ReturnType<typeof readFullTerminalTrades>>,
    enabled: window === "total",
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const trades = window === "total" ? historical : recent;
  const windowLabel = window === "total" ? "histórico armazenado" : window;
  const linkReport = useVerifiedTerminalLinks();
  const inspections = useTerminalInspectedLinks();
  const verifiedLinks = useMemo(
    () => [...(linkReport?.links ?? []), ...(inspections ?? [])],
    [linkReport?.links, inspections],
  );
  const cache = useQueryClient();
  const verify = useServerFn(verifyTerminalLinks);
  const verification = useMutation({
    mutationFn: () => verify(),
    onSuccess: (report) => cache.setQueryData(terminalKeys.verifiedLinks, report),
  });
  const savedConditions = useMemo(() => {
    const ids = new Set((query.data ?? []).map((match) => match.id));
    return [
      ...new Set<string>([
        ...(query.data ?? []).flatMap((match) =>
          (match.marketLinks ?? []).map((link: { condition_id: string }) =>
            conditionKey(link.condition_id),
          ),
        ),
        ...verifiedLinks
          .filter((link) => ids.has(link.match_id))
          .map((link) => conditionKey(link.condition_id)),
      ]),
    ]
      .filter((condition) => /^0x[0-9a-f]{64}$/.test(condition))
      .sort();
  }, [query.data, verifiedLinks]);
  const claims = useQuery({
    queryKey: [...terminalKeys.all, "condition-claims", savedConditions],
    enabled: savedConditions.length > 0,
    queryFn: async () => JSON.parse(await readClaimRows({ data: { conditionIds: savedConditions } })) as Awaited<ReturnType<typeof readConditionClaims>>,
    ...options,
  });
  const claimsReady =
    query.isSuccess &&
    !query.isError &&
    (!savedConditions.length || (claims.isSuccess && !claims.isError));
  const conditionsByMatch = useMemo(() => {
    const byMatch = new Map<string, string[]>();
    if (!claimsReady) return byMatch;
    const eligible = new Set(savedConditions);
    const owners = uniqueConditionLinks([...(claims.data ?? []), ...verifiedLinks]);
    for (const [condition, owner] of owners) {
      if (!owner || !eligible.has(condition)) continue;
      const ids = byMatch.get(owner) ?? [];
      ids.push(condition);
      byMatch.set(owner, ids);
    }
    return byMatch;
  }, [claimsReady, claims.data, savedConditions, verifiedLinks]);
  const matches = (query.data ?? []).filter(
    (m) =>
      conditionsByMatch.has(m.id) &&
      terminalMatchesSearch(
        search,
        terminalMatchName(m),
        m.tournaments?.name,
        ...(conditionsByMatch.get(m.id) ?? []),
      ) &&
      (format === "all" || m.format?.toUpperCase() === format),
  );
  const tradeDataReady = trades.isSuccess && !trades.isError;
  const marketById = new Map((claims.data ?? [])
    .filter(link => typeof link.market_name === "string" && !!link.market_name.trim())
    .map(link => [conditionKey(link.condition_id), link]));
  const walletById = new Map((catalog.data ?? []).map(w => [w.id, w]));
  const byCondition = useMemo(() => {
    const grouped = new Map<string, FlowTrade[]>();
    if (!tradeDataReady) return grouped;
    for (const trade of flowWindowRows(trades.data ?? [], window, trades.dataUpdatedAt)) {
      const condition = conditionKey(trade.condition_id);
      const rows = grouped.get(condition) ?? [];
      rows.push(trade);
      grouped.set(condition, rows);
    }
    return grouped;
  }, [tradeDataReady, trades.data, trades.dataUpdatedAt, window]);
  const conditions = new Set(matches.flatMap((m) => conditionsByMatch.get(m.id) ?? []));
  const allUpcoming = new Set((query.data ?? []).flatMap((m) => conditionsByMatch.get(m.id) ?? []));
  const selectedTrades = [...conditions].flatMap((cid) => byCondition.get(cid) ?? []);
  const unmatched = [...byCondition].filter(
    ([cid]) => !allUpcoming.has(cid) && terminalMatchesSearch(search, cid),
  );
  return (
    <div className="space-y-5">
      <TerminalPageIntro
        icon={Activity}
        eyebrow="Como o dinheiro está circulando"
        title="Fluxo de Mercado"
        description="Analise volume e carteiras por partida, lado e mercado/mapa antes ou durante o jogo. Os valores representam as operações observadas, não o mercado inteiro."
      />
      <LiveTradesFeed title="Operações ao vivo em todos os jogos" max={30} compact />
      <TerminalExplain title="O que significa fluxo líquido?">
        É o valor comprado menos o valor vendido nas operações registradas. O fluxo ajuda a observar
        mudanças de mercado, mas não altera a previsão oficial do bot. Cotações só aparecem quando verificadas.
      </TerminalExplain>
      <section aria-label="Atalhos de monitoramento por fase" className="space-y-2">
        <p className="text-sm font-semibold">Acompanhe cada fase da partida</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {([
            { title: "Pré-jogo · horas antes", period: "24h", phase: "upcoming", detail: "Volume e carteiras das últimas 24 horas." },
            { title: "Pré-jogo · 15 minutos", period: "15m", phase: "upcoming", detail: "Entradas e mudanças observadas no recorte de 15 minutos." },
            { title: "Ao vivo · 15 minutos", period: "15m", phase: "live", detail: "Operações recentes em partidas marcadas como ao vivo." },
          ] as const).map(({ title, period, phase, detail }) => (
            <button
              type="button"
              key={title}
              aria-pressed={window === period && status === phase}
              onClick={() => { setWindow(period); setStatus(phase); }}
              className={"min-h-20 rounded-xl border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " + (
                window === period && status === phase
                  ? "border-primary bg-primary/10"
                  : "border-border/70 bg-card hover:bg-muted/60"
              )}
            >
              <span className="block text-sm font-bold">{title}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{detail}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Os atalhos filtram o período e o status da partida. Não recuperam operações ausentes da fonte,
          nem confirmam que o jogo começou no horário previsto. Reversões e resgates exigem registros próprios.
        </p>
      </section>
      <TerminalToolbar
        placeholder="Buscar mercado..."
        search={search}
        onSearch={setSearch}
        refreshing={query.isFetching || trades.isFetching || claims.isFetching}
        onRefresh={() => {
          void query.refetch();
          void trades.refetch();
          if (savedConditions.length) void claims.refetch();
        }}
      >
        <TerminalSelect
          label="Período"
          value={window}
          onChange={(value) => {
            if (value === "15m" || value === "1h" || value === "24h" || value === "total")
              setWindow(value);
          }}
        >
          <option value="15m">15 minutos</option>
          <option value="1h">1 hora</option>
          <option value="24h">24 horas</option>
          <option value="total">Total armazenado</option>
        </TerminalSelect>
        <TerminalSelect
          label="Agenda"
          value={status}
          onChange={(value) => {
            if (value === "all" || value === "upcoming" || value === "live" || value === "finished") setStatus(value);
          }}
        >
          <option value="all">Todas com mercado</option>
          <option value="live">Ao vivo</option>
          <option value="upcoming">Próximas</option>
          <option value="finished">Encerradas</option>
        </TerminalSelect>
        <TerminalSelect label="Formato" value={format} onChange={setFormat}>
          <option value="all">Todos</option>
          {["BO1", "BO3", "BO5"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </TerminalSelect>
      </TerminalToolbar>
      <div className="space-y-2">
        <Button
          variant="outline"
          disabled={verification.isPending}
          onClick={() => verification.mutate()}
        >
          {verification.isPending ? "Verificando vínculos…" : "Verificar vínculos CS2"}
        </Button>
        {verification.isError && (
          <p role="alert">Não foi possível verificar os vínculos na Polymarket. Tente novamente.</p>
        )}
        {linkReport && (
          <p role="status" className="text-sm text-muted-foreground">
            {linkReport.links.length} vínculos verificados para esta sessão em{" "}
            {linkReport.checkedFixtures} partidas. {linkReport.refused + linkReport.ambiguous}{" "}
            recusados por conflito ou falta de confirmação.
          </p>
        )}
      </div>
      <TerminalState
        loading={query.isPending || trades.isPending || (claims.isFetching && !claims.data)}
        error={query.isError || trades.isError || claims.isError}
        empty={false}
        noun="mercados e negociações"
      />
      {claimsReady && !matches.length && (
        <p className="text-sm text-muted-foreground">
          Nenhuma partida com vínculo inequívoco nos filtros atuais. As operações disponíveis também
          aparecem por condição abaixo.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p>Volume vinculado ({windowLabel})</p>
          <p className="text-2xl font-bold">
            {terminalMoney(
              claimsReady && tradeDataReady && matches.length
                ? terminalTradeTotal(selectedTrades)
                : null,
            )}
          </p>
        </Card>
        <Card className="p-4">
          <p>Partidas com mercado vinculado</p>
          <p className="text-2xl font-bold">{claimsReady ? matches.length : "—"}</p>
        </Card>
        <Card className="p-4">
          <p>Negociações nos mercados filtrados</p>
          <p className="text-2xl font-bold">
            {claimsReady && tradeDataReady && matches.length ? selectedTrades.length : "—"}
          </p>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Até 100 partidas consultadas por estado. Volume bruto das carteiras registradas = compras +
        vendas. Fluxo líquido = compras − vendas.{" "}
        {tradeDataReady
          ? `Última leitura: ${terminalDate(new Date(trades.dataUpdatedAt).toISOString(), timezone)}.`
          : ""}
      </p>
      {claimsReady && !matches.length && !trades.isPending && (
        <TerminalEmpty title="Nenhuma partida vinculada neste filtro">
          Tente “Todas com mercado” ou procure o ID de uma condição. Os mercados sem partida confirmada
          aparecem separadamente abaixo, sem atribuição fictícia a uma equipe.
        </TerminalEmpty>
      )}
      <div className="grid gap-4">
        {matches.map((m) => {
          const ids = conditionsByMatch.get(m.id) ?? [];
          const rows = [...ids].flatMap((cid) => byCondition.get(cid) ?? []);
          const flow = tradeDataReady ? marketOutcomeFlows(rows) : null;
          return (
            <article key={m.id} className={friendlyCard}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold"><MatchLink id={m.id}>{terminalMatchName(m)}</MatchLink></h2>
                <span className="flex flex-wrap gap-2">
                  <Link to="/pro-terminal/integridade/$matchId" params={{matchId:m.id}} className={friendlyAction}>
                    Relatório de suspeita <ArrowRight className="size-3.5"/>
                  </Link>
                  <Link to="/pro-terminal/matches/$matchId" params={{matchId:m.id}} className={friendlyAction}>
                    Ver partida <ArrowRight className="size-3.5"/>
                  </Link>
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {m.tournaments?.name} · {m.format || "Formato não informado"} ·{" "}
                {terminalDate(m.scheduled_at, timezone)}
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Compras registradas</p>
                  <p className="mt-1 text-lg font-bold text-emerald-300">{terminalMoney(flow?.buys)}</p>
                </div>
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Vendas registradas</p>
                  <p className="mt-1 text-lg font-bold text-rose-300">{terminalMoney(flow?.sells)}</p>
                </div>
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Compras − vendas</p>
                  <p className="mt-1 text-lg font-bold">{terminalMoney(flow?.net)}</p>
                </div>
              </div>
              {flow && flow.count > 0 && (
                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span>
                    Volume nas 3 maiores carteiras: {terminalPercent(flow.top3WalletShare)}
                  </span>
                  {flow.largestTrade && (
                    <span>
                      Maior operação: {terminalMoney(flow.largestTrade.usd)} ·{" "}
                      {flow.largestTrade.side === "BUY" ? "compra" : "venda"} ·{" "}
                      {terminalDate(flow.largestTrade.at, timezone)}
                    </span>
                  )}
                </div>
              )}
              <h3 className="pt-3 font-semibold">Mercados e resultados desta partida</h3>
              <div className="grid gap-3">
                {ids.slice(0, 8).map(id => {
                  const saved = marketById.get(id);
                  const rows = byCondition.get(id) ?? [];
                  const perMarket = tradeDataReady ? marketOutcomeFlows(rows) : null;
                  const latest = [...rows].sort((a,b) => Date.parse(b.timestamp)-Date.parse(a.timestamp))[0];
                  const walletCount = new Set(rows.map(row => row.wallet_id).filter(Boolean)).size;
                  return (
                    <section key={id} id={`market-${id}`} className="scroll-mt-24 space-y-3 rounded-xl border border-border/70 bg-background/45 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-sky-300">
                            {saved?.market_name ? recordedMarketKind(saved.market_name) : "Mercado sem nome confirmado"}
                          </p>
                          <h4 className="mt-1 font-semibold">{saved?.market_name || `Mercado ${terminalShortId(id)}`}</h4>
                        </div>
                        <span className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground">
                          {rows.length} operações nesta janela
                        </span>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="rounded-lg bg-muted/30 p-3 text-sm">
                          <p className="text-xs text-muted-foreground">Compras</p>
                          <p className="mt-1 font-bold text-emerald-300">{terminalMoney(perMarket?.buys)}</p>
                        </div>
                        <div className="rounded-lg bg-muted/30 p-3 text-sm">
                          <p className="text-xs text-muted-foreground">Vendas</p>
                          <p className="mt-1 font-bold text-rose-300">{terminalMoney(perMarket?.sells)}</p>
                        </div>
                        <div className="rounded-lg bg-muted/30 p-3 text-sm">
                          <p className="text-xs text-muted-foreground">Carteiras identificadas</p>
                          <p className="mt-1 font-bold">{tradeDataReady ? walletCount : "—"}</p>
                        </div>
                      </div>
                      {perMarket?.outcomes.length ? (
                        <div className="grid gap-2 md:grid-cols-2">
                          {perMarket.outcomes.map(outcome => (
                            <div key={outcome.key} className="rounded-lg border border-border/60 p-3 text-sm">
                              <p className="font-semibold">{outcome.label || "Resultado não verificado"}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Compraram {terminalMoney(outcome.buys)} · Venderam {terminalMoney(outcome.sells)}
                              </p>
                              <p className="mt-1 text-xs">Saldo observado: <strong>{terminalMoney(outcome.net)}</strong></p>
                            </div>
                          ))}
                        </div>
                      ) : <p className="text-sm text-muted-foreground">Nenhuma operação observada neste período.</p>}
                      {!!rows.length && (
                        <details className="rounded-lg border border-border/60 p-3">
                          <summary className="cursor-pointer text-sm font-semibold">
                            Ver cronologia: últimas {Math.min(rows.length, 5)} operações
                          </summary>
                          <ol className="mt-3 space-y-3 border-l border-border pl-4 text-sm">
                            {[...rows].sort((a,b) => Date.parse(b.timestamp)-Date.parse(a.timestamp))
                              .slice(0,5).map((trade,index) => {
                                const wallet = trade.wallet_id ? walletById.get(trade.wallet_id) : null;
                                return (
                                  <li key={`${trade.timestamp}-${index}`} className="space-y-1">
                                    <p className="font-semibold">{recordedAction(trade.side, trade.outcome)}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {terminalDate(trade.timestamp, timezone)} · {terminalMoney(terminalTradeValue(trade))}
                                    </p>
                                    {wallet && <WalletLink address={wallet.address}>Ver carteira que operou</WalletLink>}
                                  </li>
                                );
                              })}
                          </ol>
                        </details>
                      )}
                      {latest && (
                        <MarketPriceTimeline conditionId={id}
                          tokenId={(latest as {token_id?: string | null}).token_id}
                          at={latest.timestamp} timezone={timezone}
                          wallet={latest.wallet_id ? walletById.get(latest.wallet_id)?.address ?? null : null}/>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        Mercado {terminalShortId(id)}. O histórico é parcial; variação do preço não é atribuída automaticamente a uma carteira.
                      </p>
                    </section>
                  );
                })}
                {ids.length > 8 && <p className="text-xs text-muted-foreground">Mais {ids.length - 8} mercados; abra a partida para consultar outros vínculos.</p>}
              </div>
            </article>
          );
        })}
      </div>
      {claimsReady && !!unmatched.length && (
        <section className="space-y-3">
          <h3 className="font-semibold">Condições fora das partidas vinculadas neste recorte</h3>
          <p className="text-xs text-muted-foreground">
            Operações do período selecionado. A lista usa busca por condição e não depende do
            formato da partida.
          </p>
          {unmatched.slice(0, 50).map(([id, rows]) => (
            <Card key={id} className="p-4 text-sm">
              <h4 className="font-semibold">Mercado ainda sem partida confirmada</h4>
              <p className="text-xs text-muted-foreground" title={id}>
                ID da condição: {terminalShortId(id)}
              </p>
              <p>
                {rows.length} negociações · {terminalMoney(terminalTradeTotal(rows))}
              </p>
            </Card>
          ))}
          {unmatched.length > 50 && (
            <p className="text-xs text-muted-foreground">
              Exibindo 50 de {unmatched.length} condições. Use a busca para localizar as demais.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
