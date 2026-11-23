import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { Card } from "@/components/ui/card";

/** Optional, read-only public CLOB stream. This does not attribute trades
 * to wallets or replace the server-side wallet ledger and alert collector.
 */
export function TerminalLiveQuoteFeed() {
  const { query, stream, feedAt } = usePolymarketLiveQuotes();
  const now = Date.now();
  const quotes = Object.values(query.data?.quotes ?? {})
    .filter(q => !q.resolved && q.status === "open")
    .sort((a, b) =>
      Number(b.fixtureStatus === "live") - Number(a.fixtureStatus === "live") ||
      Date.parse(b.capturedAt) - Date.parse(a.capturedAt),
    ).slice(0, 4);
  const hasFeed = stream === "connected" && feedAt !== null && now - feedAt < 30_000;
  return (
    <Card className="space-y-3 rounded-xl p-4" aria-label="Cotações de mercado via WebSocket">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Preços do mercado em tempo real</h3>
        <span role="status" className={"rounded-full border px-2.5 py-1 text-xs font-bold " +
          (hasFeed ? "border-emerald-500/40 text-emerald-300" : "border-amber-500/30 text-amber-300")}>
          {hasFeed ? "WEBSOCKET CONECTADO" : stream === "connecting" || stream === "reconnecting"
            ? "CONECTANDO" : "SEM STREAM CONFIRMADO"}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Livro de ofertas dos mercados CS2 vinculados. Atualiza enquanto esta seção estiver aberta.
        Não identifica a carteira de cada negócio e não garante detecção de wallets em segundos.
      </p>
      {query.isError && <p role="alert" className="text-sm text-destructive">
        A consulta de mercados verificados falhou. Sem preços ao vivo confirmados.
      </p>}
      {!query.isError && !quotes.length && <p className="text-sm text-muted-foreground">
        Nenhum mercado CS2 elegível com oferta confirmada nesta consulta.
      </p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {quotes.map(q => {
          const updated = Date.parse(q.capturedAt);
          const streamed = hasFeed && q.feed === "ws" && Number.isFinite(updated) &&
            updated <= now && now - updated < 30_000;
          return (
            <a key={q.marketId} href={q.marketUrl} target="_blank" rel="noopener noreferrer"
              className="block min-w-0 space-y-2 rounded-lg border border-border/70 bg-background/40 p-3 hover:border-primary/40">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-semibold">{q.marketTitle}</span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {streamed ? "Preço via WS" : "Último preço consultado"}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-3 text-sm">
                <span className="min-w-0">{q.team1Label}: <strong>{
                  q.team1?.ask != null ? (q.team1.ask * 100).toFixed(1) + "¢" : "—"
                }</strong></span>
                <span className="min-w-0">{q.team2Label}: <strong>{
                  q.team2?.ask != null ? (q.team2.ask * 100).toFixed(1) + "¢" : "—"
                }</strong></span>
              </div>
            </a>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Cotações informativas, não ordens executadas. WebSocket de preço e coleta
        de operações por carteira são fontes e latências diferentes.
      </p>
    </Card>
  );
}
