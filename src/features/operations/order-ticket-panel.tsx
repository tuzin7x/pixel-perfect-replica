import { useMemo, useState } from "react";
import { friendlyOrderReason } from "@/lib/engine/order-reason";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { placeOrder } from "@/lib/trading.functions";
import { useTradingStatus } from "./real-trading-panel";
import { currentUserQuery } from "@/lib/queries";
import { holdsRealAccount } from "@/lib/real-account";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Calculator, RefreshCw, Send } from "lucide-react";
import { getMatchTokens, getOrderBook } from "@/lib/operations.functions";
import { ticketPreview } from "@/lib/engine/order-ticket";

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
        <span className="rounded-full border border-amber-500/50 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-200">prévia</span>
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
      <RealSend tokenId={outcome?.tokenId ?? null} conditionId={m?.conditionId ?? null} outcome={outcome?.name ?? null} stake={stake} maxPrice={maxPrice} bestAsk={preview?.bestAsk ?? null} />
      <p className="mt-2 text-xs text-muted-foreground">Prévia calculada sobre o livro público da Polymarket na hora da leitura; o preço pode mudar antes de qualquer execução. Uma ordem real só sai depois da sua confirmação.</p>
    </section>
  );
}

/** Real send: only with the account configured and the switch on; explicit confirmation shows exactly what goes out. */
function RealSend({ tokenId, conditionId, outcome, stake, maxPrice, bestAsk }: { tokenId: string | null; conditionId: string | null; outcome: string | null; stake: number; maxPrice: number; bestAsk: number | null }) {
  const status = useTradingStatus();
  const send = useServerFn(placeOrder);
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (key: string) => send({ data: { tokenId: tokenId!, conditionId, outcome, side: "BUY", amountUsd: stake, limitPrice: maxPrice / 100, idempotencyKey: key } }),
    onSuccess: () => { setConfirm(null); void client.invalidateQueries({ queryKey: ["trading-status"] }); },
  });
  const d = status.data;
  const holder = holdsRealAccount(useQuery(currentUserQuery).data?.id);
  const blockers: string[] = [];
  if (!holder) blockers.push("Para operar, use a sua própria carteira em Carteira (cada conta tem a sua).");
  else if (!d) blockers.push("Verificando a conta…");
  else {
    if (!d.secretsOk) blockers.push("Carteira não configurada no servidor (veja Operações).");
    if (!d.flags.real) blockers.push("Ordens reais desligadas (Operações).");
    if (d.geo.blocked !== false) blockers.push(`País do servidor não liberado pela Polymarket (${d.geo.country ?? "?"}).`);
    if (stake * 100 > d.settings.maxOrderCents) blockers.push(`Acima do limite por ordem (US$ ${d.settings.maxOrderCents / 100}).`);
    if (d.spentTodayCents + stake * 100 > d.settings.maxDayCents) blockers.push("Passaria do limite do dia.");
  }
  if (!tokenId) blockers.push("Escolha mercado e lado.");
  const ready = blockers.length === 0;
  const res = m.data?.order as { status?: string; reason?: string | null } | undefined;
  return (
    <div className="mt-3 space-y-2">
      {!confirm ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!ready} onClick={() => setConfirm(crypto.randomUUID())}
            className={"inline-flex min-h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-bold " + (ready ? "bg-emerald-600 text-white" : "cursor-not-allowed border border-red-500/40 text-red-200 opacity-80")}>
            {ready ? <Send className="size-4" aria-hidden="true" /> : <Ban className="size-4" aria-hidden="true" />} {ready ? "Enviar ordem real" : "Ordem real indisponível"}
          </button>
          {!ready && <span className="text-xs text-muted-foreground">{blockers.join(" ")}</span>}
        </div>
      ) : (
        <div className="rounded-xl border-2 border-emerald-500/60 p-3 text-sm" role="alertdialog" aria-label="Confirmar ordem real">
          <p className="font-bold">Confirmar ordem REAL</p>
          <p>Comprar <b>{outcome}</b> com <b>US$ {stake.toFixed(2)}</b>, pagando no máximo <b>{maxPrice}¢</b> por cota{bestAsk != null ? ` (melhor oferta agora ${Math.round(bestAsk * 100)}¢)` : ""}. Executa o que houver até esse preço; o resto é cancelado.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={m.isPending} onClick={() => m.mutate(confirm)} className="min-h-10 rounded-lg bg-emerald-600 px-4 font-bold text-white">{m.isPending ? "Enviando…" : "Confirmar e enviar"}</button>
            <button type="button" disabled={m.isPending} onClick={() => setConfirm(null)} className="min-h-10 rounded-lg border border-border px-4">Cancelar</button>
          </div>
        </div>
      )}
      {m.isError && <p role="alert" className="text-sm text-red-300">{(m.error as Error).message}</p>}
      {res && <p role="status" className="text-sm">Resultado: <b>{res.status}</b>{res.reason ? ` · ${friendlyOrderReason(res.reason).text}` : ""}. Veja o histórico em Operações.</p>}
    </div>
  );
}
