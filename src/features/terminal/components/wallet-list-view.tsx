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
import { marketChip, splitEventTitle } from "@/features/terminal/lib/terminal-friendly-copy";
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
      <ul className="space-y-2">
        {displayed.map(w => {
          const evidence = large.wallets.get(w.id);
          const trade = topByWallet.get(w.id);
          const market = trade ? byMarket.get(trade.condition_id.toLowerCase()) : null;
          const choice = trade?.outcome_index != null && market?.outcomes?.[trade.outcome_index]
            ? market.outcomes[trade.outcome_index] : trade?.outcome;
          const usd = trade ? terminalTradeValue(trade) : null;
          const total = recent.isSuccess ? volumes.get(w.id) ?? 0 : null;
          const question = market?.question || null;
          const ev = splitEventTitle(market?.eventTitle || question);
          const chip = marketChip(question || market?.eventTitle);
          const price = trade ? Number(trade.price) : NaN;
          const odd = Number.isFinite(price) && price > 0 && price < 1 ? 1 / price : null;
          // A sell at >= 98c is collecting a decided market (the team already won), not leaving a bet.
          const cashout = trade?.side === "SELL" && Number.isFinite(price) && price >= 0.98;
          const buy = trade?.side === "BUY", sell = trade?.side === "SELL" && !cashout;
          const tone = buy ? "emerald" : sell ? "rose" : "zinc";
          return (
            <li key={w.id} className={`relative overflow-hidden rounded-xl border bg-card/70 ${buy ? "border-emerald-500/30" : sell ? "border-rose-500/30" : "border-border/60"}`}>
              <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${buy ? "bg-emerald-500" : sell ? "bg-rose-500" : "bg-zinc-600"}`} />
              <div className="grid grid-cols-1 gap-3 p-3 pl-4 md:grid-cols-[minmax(0,1fr)_minmax(12rem,15rem)_auto] md:items-center">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Clock3 className="size-3" aria-hidden="true"/>{terminalDate(trade?.timestamp ?? w.last_activity_at, timezone)}
                    {ev.tournament && <span className="truncate">· {ev.tournament}</span>}
                  </p>
                  <p className="mt-0.5 truncate text-base font-bold">{ev.match ?? (trade ? "Partida ainda não identificada" : "Sem operação nesta amostra")}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <Link to="/pro-terminal/wallets/$address" params={{ address: w.address }} className="inline-flex items-center gap-1 font-mono font-semibold hover:underline">
                      <Wallet className="size-3" aria-hidden="true"/>{terminalWalletName(w)}
                    </Link>
                    {w.is_watched && <Badge variant="outline">seguida</Badge>}
                    {flagged.has(w.id) && <Badge variant="outline" className="border-amber-500/50 text-amber-300">alerta</Badge>}
                    <span className="text-muted-foreground">· volume {terminalMoney(total)}{evidence ? ` · maior ${terminalMoney(evidence.largestTradeUsd)}` : ""}</span>
                  </p>
                </div>
                {trade ? (
                  <div className={`rounded-lg border px-3 py-2 ${buy ? "border-emerald-500/40 bg-emerald-500/[0.07]" : sell ? "border-rose-500/40 bg-rose-500/[0.07]" : "border-border"}`}>
                    <p className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
                      <span className={buy ? "text-emerald-300" : sell ? "text-rose-300" : "text-muted-foreground"}>{buy ? "Apostou em" : sell ? "Vendeu (saiu de)" : cashout ? "Resgatou (já ganhou)" : "Operou"}</span>
                      <span className="rounded bg-foreground/10 px-1.5 py-0.5 text-foreground">{chip}</span>
                    </p>
                    <p className="mt-0.5 truncate text-lg font-black">{choice || "resultado não identificado"}</p>
                    <p className="text-xs text-muted-foreground">
                      {odd ? <>odd <b className="text-foreground">{odd.toFixed(2).replace(".", ",")}</b> · </> : null}
                      {Number.isFinite(price) ? `${(price * 100).toFixed(1).replace(".", ",")}¢` : "preço não informado"}
                    </p>
                  </div>
                ) : <div className="text-xs text-muted-foreground">Sem operação identificável nesta amostra.</div>}
                <div className="flex items-center justify-between gap-3 md:flex-col md:items-end">
                  <p className={`text-2xl font-black tabular-nums ${tone === "emerald" ? "text-emerald-300" : tone === "rose" ? "text-rose-300" : ""}`}>{terminalMoney(usd)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <Link className="rounded-md border border-border px-2 py-1 text-xs font-semibold hover:bg-muted" to="/pro-terminal/wallets/$address" params={{ address: w.address }}>
                      Perfil <ArrowRight className="inline size-3"/>
                    </Link>
                    {trade && (
                      <Link className="rounded-md border border-border px-2 py-1 text-xs font-semibold hover:bg-muted" to="/pro-terminal/market-flow" hash={`market-${trade.condition_id.toLowerCase()}`}>
                        Mercado
                      </Link>
                    )}
                    {flagged.has(w.id) && (
                      <Link className="rounded-md border border-amber-500/40 px-2 py-1 text-xs font-semibold text-amber-200 hover:bg-muted" to="/pro-terminal/anomaly">Alertas</Link>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        "Apostou em" = comprou cotas desse time. "Vendeu (saiu de)" = vendeu cotas desse time, isto é, tirou dinheiro dele.
        "Resgatou (já ganhou)" = vendeu a 98¢ ou mais, quando o resultado já estava decidido: é recolher o prêmio, não um sinal.
        Odd = 1 ÷ preço pago. Cada linha mostra a última operação acima do limite; o perfil tem o histórico completo.
      </p>
    </div>
  );
}
