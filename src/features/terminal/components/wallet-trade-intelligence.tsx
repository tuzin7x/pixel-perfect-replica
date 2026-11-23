import { useMemo } from "react";
import { relevantTerminalTrades } from "@/features/terminal/lib/terminal-transaction-evidence";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Clock3, ExternalLink, Radar, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { readTerminalMarketIdentities } from "@/lib/pro-terminal.functions";
import type { WalletAddressRow } from "@/lib/pro-terminal-readers";
import type { TerminalMarketIdentity } from "@/lib/terminal-market-identity.server";
import {
  terminalMoney, terminalShortId, terminalTradeValue, terminalWalletName,
} from "@/lib/pro-terminal-view";
import { terminalDate } from "./terminal-shared";
import { recordedAction, recordedMarketKind } from "@/features/terminal/lib/terminal-friendly-copy";
import { friendlyAction } from "./terminal-friendly";
import { MarketPriceTimeline } from "@/features/terminal/components/market-price-timeline";

type Trade = {
  id: string;
  wallet_id: string | null;
  condition_id: string;
  transaction_hash?: string | null;
  token_id?: string | null;
  side: string;
  size: number | string | null;
  price: number | string | null;
  value_usd?: number | string | null;
  outcome: string | null;
  outcome_index: number | null;
  timestamp: string;
  received_at?: string | null;
};
type Props = {
  trades: readonly Trade[];
  wallets: readonly WalletAddressRow[];
  minimumUsd: number;
  timezone: string;
  asOf: number;
};
const validHash = (value: unknown) =>
  typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value);
const validPrice = (value: unknown) => {
  const price = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(price) && price >= 0 && price <= 1 ? price : null;
};
function recordedOutcome(trade: Trade, market?: TerminalMarketIdentity) {
  const fromGamma = market?.outcomes[trade.outcome_index ?? -1];
  const token = market?.clobTokenIds[trade.outcome_index ?? -1];
  if (typeof fromGamma === "string" && fromGamma.trim() && token === trade.token_id &&
      (!trade.outcome || fromGamma.trim().toLowerCase() === trade.outcome.trim().toLowerCase())) return fromGamma;
  return trade.outcome?.trim() || null;
}

/** Recent recorded fills, not a fabricated betting recommendation or a websocket feed. */
export function WalletTradeIntelligence({ trades, wallets, minimumUsd, timezone, asOf }: Props) {
  const readMarkets = useServerFn(readTerminalMarketIdentities);
  const ranked = useMemo(() => relevantTerminalTrades(trades, asOf, minimumUsd)
    .map((trade) => ({ trade, usd: terminalTradeValue(trade) }))
    .filter(({ trade, usd }) =>
      typeof usd === "number" && usd >= minimumUsd && Number.isFinite(Date.parse(trade.timestamp)))
    .sort((a, b) => Date.parse(b.trade.timestamp) - Date.parse(a.trade.timestamp))
    .slice(0, 12), [trades, minimumUsd, asOf]);
  const ids = useMemo(() =>
    [...new Set(ranked.map(({ trade }) => trade.condition_id.toLowerCase()))]
      .filter((id) => /^0x[0-9a-f]{64}$/.test(id)).slice(0, 20),
  [ranked]);
  const markets = useQuery({
    queryKey: ["pro-terminal", "gamma-identity", ...ids],
    queryFn: () => readMarkets({ data: { conditionIds: ids } }),
    enabled: ids.length > 0,
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });
  const marketById = new Map((markets.data ?? []).map((market) => [market.conditionId, market]));
  const walletById = new Map(wallets.map((wallet) => [wallet.id, wallet]));
  return (
    <section className="space-y-3" aria-label="Negociações explicadas por mercado">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-300">
            <Radar className="size-4" aria-hidden="true" /> Inteligência de carteiras
          </div>
          <h3 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">
            Quem comprou, vendeu e em qual resultado
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Operações registradas de pelo menos {terminalMoney(minimumUsd)}. Valor e preço são da execução, não da cotação atual.
          </p>
        </div>
        <span className="rounded-full border border-border/70 px-3 py-1.5 text-xs text-muted-foreground">
          {ranked.length} operações em destaque
        </span>
      </div>

      {markets.isError && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm">
          Metadados da Polymarket indisponíveis. Os nomes dos mercados não serão inventados; IDs e transações continuam visíveis.
        </p>
      )}
      {!ranked.length && (
        <div className="rounded-xl border border-dashed border-border/80 bg-card/60 p-6">
          <p className="font-semibold">Nenhuma operação acima do limite neste recorte</p>
          <p className="mt-1 text-sm text-muted-foreground">Isso não comprova ausência de operações no mercado. Confira a cobertura da coleta e o limite selecionado.</p>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {ranked.map(({ trade, usd }) => {
          const market = marketById.get(trade.condition_id.toLowerCase());
          const wallet = trade.wallet_id ? walletById.get(trade.wallet_id) : null;
          const choice = recordedOutcome(trade, market);
          const isBuy = trade.side === "BUY";
          const price = validPrice(trade.price);
          const slug = market?.eventSlug;
          const link = slug ? `https://polymarket.com/event/${slug}` : null;
          const tradeAt = Date.parse(trade.timestamp);
          const delay = trade.received_at && Number.isFinite(Date.parse(trade.received_at))
            ? Date.parse(trade.received_at) - tradeAt : null;
          return (
            <article
              key={trade.id}
              className="group rounded-2xl border border-border/75 bg-card p-4 shadow-sm transition-colors hover:border-foreground/20 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${isBuy ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                      {isBuy ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                      {isBuy ? "COMPROU" : "VENDEU"}
                    </span>
                    <span className="text-xs text-muted-foreground">{terminalDate(trade.timestamp, timezone)}</span>
                  </div>
                  <p className="mt-2 text-lg font-bold leading-snug">
                    {recordedAction(trade.side, choice)}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {market?.eventTitle || market?.question || `Mercado ${terminalShortId(trade.condition_id)}`}
                  </p>
                  {market?.question && <p className="mt-1 text-xs text-sky-300">{recordedMarketKind(market.question)}</p>}
                  {market?.question && market.question !== market.eventTitle && (
                    <p className="mt-1 text-xs text-muted-foreground">Mercado: {market.question}</p>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-2xl font-black tabular-nums tracking-tight">{terminalMoney(usd)}</p>
                  <p className="text-[11px] text-muted-foreground">Valor observado</p>
                  <p className="text-[11px] text-muted-foreground">{Number(trade.size).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} cotas · quantidade, não dólares</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Resultado negociado</p>
                  <p className="mt-1 text-base font-bold text-foreground">{choice || "Não identificado"}</p>
                  <p className="text-[11px] text-muted-foreground">{isBuy ? "Comprou cotas desse resultado" : "Vendeu cotas desse resultado"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Preço executado</p>
                  <p className="mt-1 text-base font-bold tabular-nums">
                    {price == null ? "Não informado" : `${(price * 100).toFixed(1)}¢`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {price != null && price > 0 ? `Probabilidade implícita ~${(price * 100).toFixed(1)}%` : "Sem preço comprovado"}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <Link to="/pro-terminal/market-flow" hash={`market-${trade.condition_id}`}
                  className={friendlyAction}>Explorar este mercado <ArrowUpRight className="size-3.5"/></Link>
                <div className="flex items-center gap-2">
                  <Wallet className="size-3.5 text-sky-300" aria-hidden="true" />
                  {wallet ? (
                    <Link
                      to="/pro-terminal/wallets/$address"
                      params={{ address: wallet.address }}
                      hash={`trade-${trade.id}`}
                      className="font-mono font-semibold text-sky-300 hover:underline"
                    >{terminalWalletName(wallet)} <ArrowUpRight className="inline size-3" /></Link>
                  ) : <span className="font-mono text-muted-foreground">Carteira sem perfil vinculado</span>}
                </div>
                {link && (
                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline">
                    Abrir mercado <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
              <MarketPriceTimeline conditionId={trade.condition_id} tokenId={trade.token_id} at={trade.timestamp} timezone={timezone} wallet={wallet?.address ?? null} />
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-border/50 pt-3 text-[11px] text-muted-foreground">
                <span title={trade.condition_id}>Condição: {terminalShortId(trade.condition_id)}</span>
                <span>Recebimento: {delay != null && delay >= 0 ? `${Math.round(delay / 1000)}s após operação` : "não medido"}</span>
                {validHash(trade.transaction_hash) && (
                  <a href={`https://polygonscan.com/tx/${trade.transaction_hash}`} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">
                    Transação <ExternalLink className="inline size-3" aria-hidden="true" />
                  </a>
                )}
                {!market && <span>Nome do mercado ainda não verificado na Gamma</span>}
              </div>
            </article>
          );
        })}
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
        Atualização da lista: {terminalDate(new Date(asOf).toISOString(), timezone)}.
        Metadados atuais da Gamma são apenas um snapshot e não reconstituem o preço histórico.
      </p>
    </section>
  );
}
