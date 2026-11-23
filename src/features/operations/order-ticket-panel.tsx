import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Calculator, RefreshCw } from "lucide-react";
import { getMatchTokens, getOrderBook } from "@/lib/operations.functions";
import { ticketPreview } from "@/lib/engine/order-ticket";
import { realTradingBlockers } from "@/lib/engine/copytrade";

const cents = (p: number | null) => (p == null ? "—" : `${(p * 100).toFixed(1)}¢`);
const usd = (x: number) => "US$ " + x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Compact ticket inside the match analysis. Simulation only: the "send" button is disabled with the reasons. */
export function OrderTicketPanel({ matchId }: { matchId: string }) {
  const readTokens = useServerFn(getMatchTokens);
  const readBook = useServerFn(getOrderBook);
  const tokens = useQuery({ queryKey: ["operations", "tokens", matchId], queryFn: () => readTokens({ data: { matchId } }), staleTime: 5 * 60_000, meta: { persist: false } });
  const [market, setMarket] = useState(0);
  const [side, setSide] = useState(0);
  const [stake, setStake] = useState(10);
  const [maxPrice, setMaxPrice] = useState(90);
  const m = tokens.data?.[market];
  const outcome = m?.outcomes[side] ?? m?.outcomes[0];
  const book = useQuery({
    queryKey: ["operations", "book", outcome?.tokenId],
    queryFn: () => readBook({ data: { tokenId: outcome!.tokenId } }),
    enabled: !!outcome,
    staleTime: 15_000,
    refetchInterval: 30_000,
    meta: { persist: false },
  });
  const preview = useMemo(() => book.data ? ticketPreview(book.data.asks, book.data.bids, Math.min(10_000, Math.max(0, stake)), { maxPrice: maxPrice / 100, minOrderSize: book.data.minOrderSize ?? undefined }) : null, [book.data, stake, maxPrice]);
  const ageSec = book.data ? Math.round((Date.now() - book.data.readAt) / 1000) : null;
  if (tokens.isLoading) return <p className="text-sm text-muted-foreground">Carregando mercados da partida…</p>;
  if (!tokens.data?.length) return <p className="text-sm text-muted-foreground">Sem mercado da Polymarket com cotas identificadas para esta partida.</p>;
  return (
    <section className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4" aria-label="Ticket simulado">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Calculator className="size-4" aria-hidden="true" /> Ticket de operação</h2>
        <span className="rounded-full border border-amber-500/50 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-200">simulação</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-semibold">Mercado
          <select value={market} onChange={(e) => { setMarket(Number(e.target.value)); setSide(0); }} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm">
            {tokens.data.map((t, i) => <option key={t.conditionId} value={i}>{t.market}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Lado
          <select value={side} onChange={(e) => setSide(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm">
            {m?.outcomes.map((o, i) => <option key={o.tokenId} value={i}>{o.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Valor (US$)
          <input type="number" min={1} max={10000} value={stake} onChange={(e) => setStake(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" />
        </label>
        <label className="text-sm font-semibold">Preço máximo (¢)
          <input type="number" min={1} max={99} value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" />
        </label>
      </div>
      {book.isError && <p role="alert" className="mt-2 text-sm text-red-300">{(book.error as Error).message}</p>}
      {preview && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Melhor venda / compra</dt><dd>{cents(preview.bestAsk)} / {cents(preview.bestBid)}</dd></div>
          <div><dt className="text-muted-foreground">Preço médio</dt><dd>{cents(preview.avgPrice)}{preview.slippage ? ` (+${(preview.slippage * 100).toFixed(1)}¢)` : ""}</dd></div>
          <div><dt className="text-muted-foreground">Cotas</dt><dd>{preview.shares.toFixed(2)}</dd></div>
          <div><dt className="text-muted-foreground">Custo total (com taxa)</dt><dd>{usd(preview.costUsd)} <span className="text-xs text-muted-foreground">taxa {usd(preview.feeUsd)}</span></dd></div>
          <div><dt className="text-muted-foreground">Se ganhar recebe</dt><dd>{usd(preview.payoutUsd)}</dd></div>
          <div><dt className="text-muted-foreground">Lucro se ganhar</dt><dd className="text-emerald-300">{usd(preview.profitIfWinUsd)}</dd></div>
          <div><dt className="text-muted-foreground">Não executado</dt><dd>{usd(preview.unfilledUsd)}</dd></div>
          <div><dt className="text-muted-foreground">Livro lido</dt><dd>{ageSec == null ? "—" : `há ${ageSec} s`} <button type="button" onClick={() => void book.refetch()} className="ml-1 inline-flex items-center text-primary" aria-label="Atualizar cotação"><RefreshCw className="size-3.5" aria-hidden="true" /></button></dd></div>
        </dl>
      )}
      {preview?.warnings.length ? <ul className="mt-2 list-disc pl-5 text-sm text-amber-200">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled className="inline-flex min-h-10 cursor-not-allowed items-center gap-1.5 rounded-lg border border-red-500/40 px-4 text-sm font-bold text-red-200 opacity-80">
          <Ban className="size-4" aria-hidden="true" /> Enviar ordem real (bloqueado)
        </button>
        <span className="text-xs text-muted-foreground">{realTradingBlockers({ geoblocked: null, country: "BR", accountConnected: false }).slice(0, 2).join(" ")}</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Prévia calculada sobre o livro público da Polymarket na hora da leitura; o preço pode mudar antes de qualquer execução. Nenhuma ordem é enviada.</p>
    </section>
  );
}
