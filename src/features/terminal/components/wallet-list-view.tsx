import { useMemo, useState } from "react";
import { relevantTerminalTrades } from "@/features/terminal/lib/terminal-transaction-evidence";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Binoculars, Clock3, Landmark, Radio, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  readTrackedWallets, readRecentWalletTrades,
} from "@/lib/pro-terminal-readers";
import { readTerminalMarketIdentities, readTerminalUnresolvedWalletAnomalies, readTerminalListWallets, readTerminalListTrades } from "@/lib/pro-terminal.functions";
import {
  terminalKeys, terminalMatchesSearch, terminalMoney, terminalNumber,
  terminalWalletName, terminalWalletVolumes, terminalTradeValue, terminalShortId,
} from "@/lib/pro-terminal-view";
import { recordedAction, recordedActionExplanation, recordedMarketKind } from "@/features/terminal/lib/terminal-friendly-copy";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { useTerminalLargeMovements } from "@/lib/use-terminal-large-movements";
import { TerminalToolbar, TerminalSelect, TerminalState, WalletLink, terminalDate } from "./terminal-shared";
import {
  TerminalPageIntro, TerminalExplain, TerminalStat, TerminalEmpty, friendlyCard, friendlyAction,
} from "./terminal-friendly";

export function WalletListView() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("large");
  const { polling, timezone, preferences } = useTerminalPreferences();
  const readAnomalyBadges = useServerFn(readTerminalUnresolvedWalletAnomalies);
  const readListWallets = useServerFn(readTerminalListWallets);
  const readListTrades = useServerFn(readTerminalListTrades);
  const options = { staleTime: 30_000, refetchInterval: polling, refetchIntervalInBackground: false };
  const query = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: async () => JSON.parse(await readListWallets()) as Awaited<ReturnType<typeof readTrackedWallets>>, ...options,
  });
  const anomalies = useQuery({
    queryKey: terminalKeys.walletAnomalies,
    queryFn: () => readAnomalyBadges(), ...options,
  });
  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: async () => JSON.parse(await readListTrades()) as Awaited<ReturnType<typeof readRecentWalletTrades>>, ...options,
  });
  const volumes = terminalWalletVolumes(recent.data ?? []);
  const large = useTerminalLargeMovements(
    recent.isError ? undefined : recent.data, recent.dataUpdatedAt, preferences.minTradeUsd,
  );
  const flagged = new Set(anomalies.data?.map(a => a.wallet_id));
  const wallets = (query.data ?? []).filter(w =>
    terminalMatchesSearch(search, w.address, w.alias) &&
    (filter === "large" ? large.wallets.has(w.id)
      : filter === "all" || (filter === "watched" ? w.is_watched
        : filter === "anomaly" ? flagged.has(w.id) : w.source === filter)),
  );
  wallets.sort((a, b) => {
    const sized = (id: string) => {
      const e = large.wallets.get(id);
      return Math.max(e?.largestTradeUsd ?? 0, e?.peakEntryUsd ?? 0);
    };
    return filter === "large" ? sized(b.id) - sized(a.id)
      : Date.parse(b.last_activity_at ?? "") - Date.parse(a.last_activity_at ?? "");
  });

  // One observable operation per wallet, with bounded Gamma name resolution.
  // We never label a BUY as verified inventory growth or use a stale market quote as execution price.
  const displayed = wallets.slice(0, 100);
  const topByWallet = useMemo(() => {
    const result = new Map<string, NonNullable<typeof recent.data>[number]>();
    const candidates = filter === "large"
      ? relevantTerminalTrades(recent.data ?? [], recent.dataUpdatedAt, preferences.minTradeUsd)
      : recent.data ?? [];
    for (const trade of candidates) {
      if (!trade.wallet_id || !Number.isFinite(Date.parse(trade.timestamp))) continue;
      const previous = result.get(trade.wallet_id);
      if (!previous || Date.parse(trade.timestamp) > Date.parse(previous.timestamp))
        result.set(trade.wallet_id, trade);
    }
    return result;
  }, [recent.data, recent.dataUpdatedAt, filter, preferences.minTradeUsd]);
  const readMarkets = useServerFn(readTerminalMarketIdentities);
  const marketIds = [...new Set(displayed
    .map(w => topByWallet.get(w.id)?.condition_id?.toLowerCase())
    .filter((id): id is string => !!id && /^0x[0-9a-f]{64}$/.test(id)))].slice(0, 20);
  const marketNames = useQuery({
    queryKey: ["pro-terminal", "wallet-cards-markets", ...marketIds],
    queryFn: () => readMarkets({ data: { conditionIds: marketIds } }),
    enabled: marketIds.length > 0,
    staleTime: 60_000, retry: 1, refetchOnWindowFocus: false,
  });
  const byMarket = new Map((marketNames.data ?? []).map(m => [m.conditionId.toLowerCase(), m]));
  const totalVolume = recent.isSuccess
    ? displayed.reduce((sum, w) => sum + (volumes.get(w.id) ?? 0), 0)
    : null;
  const refreshing = query.isFetching || anomalies.isFetching || recent.isFetching;

  return (
    <div className="space-y-5">
      <TerminalPageIntro
        eyebrow="Quem está movimentando os mercados"
        title="Grandes Carteiras"
        description="Veja quem comprou ou vendeu, qual resultado foi negociado e quanto foi movimentado. A carteira fica identificada, mas o endereço técnico não domina a tela."
        icon={Binoculars}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <TerminalStat label="Carteiras nesta seleção" value={query.isSuccess && !large.error ? wallets.length : "—"}
          footnote={filter === "large" ? "Atingiram o limite de operações observado." : "Dentro dos filtros atuais."} icon={Wallet} />
        <TerminalStat label="Volume observado na lista" value={totalVolume == null ? "—" : terminalMoney(totalVolume)}
          footnote="Compras + vendas destas carteiras, no recorte recebido; não é lucro." icon={Landmark}/>
        <TerminalStat label="Com alertas registrados" value={anomalies.isSuccess
          ? displayed.filter(w => flagged.has(w.id)).length : "—"}
          footnote="Alertas têm evidência para investigação, não são prova de fraude." icon={Radio}/>
      </div>
      <TerminalExplain title="Como ler esta tela">
        “Comprou” e “vendeu” indicam operações registradas. O sistema não conhece toda a posição de uma carteira
        só por essas operações. Clique em <strong>Ver perfil</strong> para consultar o histórico e as posições públicas.
      </TerminalExplain>
      <div className={friendlyCard}>
        <TerminalToolbar
          placeholder="Buscar carteira por endereço ou apelido"
          search={search} onSearch={setSearch} refreshing={refreshing}
          onRefresh={() => { void query.refetch(); void anomalies.refetch(); void recent.refetch(); }}
        >
          <TerminalSelect label="Mostrar" value={filter} onChange={setFilter}>
            <option value="large">Grandes carteiras</option>
            <option value="all">Todas as cadastradas</option>
            <option value="watched">Acompanhadas</option>
            <option value="anomaly">Com alertas</option>
            <option value="manual">Manuais</option>
            <option value="discovered">Descobertas automaticamente</option>
          </TerminalSelect>
        </TerminalToolbar>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Exibindo {wallets.length} de {query.data?.length ?? "—"} carteiras consultadas.
          {filter === "large" && ` Limite: ${terminalMoney(preferences.minTradeUsd)} por operação individual. Operações menores continuam no histórico.`}
          {" "}Os dados cobrem apenas o histórico retornado pela fonte.
        </p>
      </div>
      {filter === "large" && large.error && <p role="alert" className="text-sm text-destructive">{large.error}</p>}
      <TerminalState
        loading={query.isPending || anomalies.isPending || (filter === "large" && recent.isPending)}
        error={query.isError || anomalies.isError || recent.isError}
        empty={!wallets.length && (filter !== "large" || !large.error)}
        noun="carteiras e operações"
      />
      {!wallets.length && !query.isPending && !query.isError && (
        <TerminalEmpty title="Nenhuma carteira corresponde à busca">
          Troque o filtro ou atualize as operações. Isso não significa que não existam carteiras ativas fora da amostra.
        </TerminalEmpty>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {displayed.map(w => {
          const evidence = large.wallets.get(w.id);
          const trade = topByWallet.get(w.id);
          const market = trade ? byMarket.get(trade.condition_id.toLowerCase()) : null;
          const choice = trade?.outcome_index != null && market?.outcomes?.[trade.outcome_index]
            ? market.outcomes[trade.outcome_index] : trade?.outcome;
          const title = trade ? recordedAction(trade.side, choice) : "Aguardando operação identificada";
          const usd = trade ? terminalTradeValue(trade) : null;
          const total = recent.isSuccess ? volumes.get(w.id) ?? 0 : null;
          const namedMarket = market?.question || market?.eventTitle || null;
          return (
            <article key={w.id} className={friendlyCard}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
                    <Wallet className="size-3.5" aria-hidden="true"/>
                    <span>{terminalWalletName(w)}</span>
                    {w.is_watched && <Badge variant="outline">Acompanhada</Badge>}
                    {flagged.has(w.id) && <Badge variant="outline">Alerta para investigar</Badge>}
                  </div>
                  <h2 className="text-lg font-bold leading-snug">{title}</h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {trade ? recordedActionExplanation(trade.side)
                      : "Nenhuma operação identificável nesta amostra. Consulte o perfil para o histórico."}
                  </p>
                </div>
                {trade && (
                  <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${trade.side === "BUY"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : trade.side === "SELL" ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                      : "border-border text-muted-foreground"}`}>
                    {trade.side === "BUY" ? "COMPRA" : trade.side === "SELL" ? "VENDA" : "OPERAÇÃO"}
                  </span>
                )}
              </div>
              <div className="my-4 grid gap-3 rounded-xl bg-muted/25 p-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Onde aconteceu</p>
                  <p className="mt-1 text-sm font-semibold">
                    {market?.eventTitle || namedMarket || (trade ? "Partida ainda não identificada" : "Mercado não disponível")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {namedMarket ? recordedMarketKind(namedMarket) : "Mercado sem nome verificado"}
                    {trade && !namedMarket && ` · ID ${terminalShortId(trade.condition_id)}`}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{filter === "large" ? "Última operação acima do limite" : "Última operação observada"}</p>
                  <p className="mt-1 text-xl font-black tabular-nums">{terminalMoney(usd)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <Clock3 className="mr-1 inline size-3" aria-hidden="true"/>
                    {terminalDate(trade?.timestamp ?? w.last_activity_at, timezone)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <span>Volume na amostra: <strong className="text-foreground">{terminalMoney(total)}</strong></span>
                {evidence && <span>Maior operação: <strong className="text-foreground">{terminalMoney(evidence.largestTradeUsd)}</strong></span>}
                <span>Negociações no perfil: {terminalNumber(w.analytics?.total_trades) ?? "não verificadas"}</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-4">
                <Link className={friendlyAction} to="/pro-terminal/wallets/$address" params={{ address: w.address }}>
                  Ver perfil e operações <ArrowRight className="size-3.5"/>
                </Link>
                {trade && (
                  <Link className={friendlyAction} to="/pro-terminal/market-flow" hash={`market-${trade.condition_id.toLowerCase()}`}>
                    Ver mercado
                  </Link>
                )}
                {flagged.has(w.id) && (
                  <Link className={friendlyAction} to="/pro-terminal/anomaly">
                    Investigar alertas
                  </Link>
                )}
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">
                Carteira: <WalletLink address={w.address}>{w.address.slice(0, 8)}…{w.address.slice(-6)}</WalletLink>.
                Exposição, taxa de acerto e lucro não são inferidos destes valores.
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
