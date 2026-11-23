import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { recordedAction, recordedMarketKind } from "@/features/terminal/lib/terminal-friendly-copy";
import { friendlyAction } from "./terminal-friendly";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ArrowUpRight, CircleAlert, Clock3, ExternalLink, RefreshCw, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readTerminalLivePublicFills } from "@/lib/pro-terminal.functions";
import { terminalMoney, terminalShortId } from "@/lib/pro-terminal-view";
import { terminalDate } from "./terminal-shared";
import { MarketPriceTimeline } from "@/features/terminal/components/market-price-timeline";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";

function since(iso: string, now = Date.now()) {
  const elapsed = now - Date.parse(iso);
  if (!Number.isFinite(elapsed) || elapsed < -60_000) return "horário não confirmado";
  if (elapsed < 60_000) return `há ${Math.round(Math.max(0, elapsed) / 1000)}s`;
  if (elapsed < 3_600_000) return `há ${Math.floor(elapsed / 60_000)}min`;
  return `há ${Math.floor(elapsed / 3_600_000)}h`;
}

/** Short-lived public snapshot; never presented as a background worker or ledger. */
export function LivePolymarketSource({ timezone }: { timezone: string }) {
  const [expanded, setExpanded] = useState(false);
  const load = useServerFn(readTerminalLivePublicFills);
  const query = useQuery({
    queryKey: ["pro-terminal", "public-source-v2"],
    queryFn: () => load(),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const snapshot = query.data;
  const { preferences } = useTerminalPreferences();
  const minimum = Math.max(1000, preferences.minTradeUsd);
  const fills = snapshot?.fills.filter(fill => fill.valueUsd >= minimum) ?? [];
  const byMarket = new Map((snapshot?.markets ?? []).map((m) => [m.conditionId, m]));
  const checked = snapshot?.checkedAt;
  const last = fills[0]?.at;
  const freshEvent = last && Date.now() - Date.parse(last) < 5 * 60_000 &&
    Date.now() >= Date.parse(last);
  return (
    <section className="space-y-4 overflow-hidden rounded-2xl border border-border/75 bg-card p-4 shadow-sm sm:p-6" aria-label="Operações públicas recentes da Polymarket">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-sky-300">
            <Radio className="size-4" aria-hidden="true" />
            Polymarket · consulta direta
          </p>
          <h3 className="mt-2 text-xl font-black sm:text-2xl">O que acabou de ser negociado</h3>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Dados públicos da Data API v2, consultados periodicamente. Primeira página de até 5 mercados CS2 selecionados; não é cobertura integral nem histórico persistido.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className={`rounded-full border px-3 py-1 text-xs font-bold ${query.isError ? "border-rose-500/40 bg-rose-500/10 text-rose-300" : !snapshot ? "border-border bg-background text-muted-foreground" : freshEvent ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-amber-500/40 bg-amber-500/10 text-amber-300"}`}>
            {query.isError ? "FONTE INDISPONÍVEL" : !snapshot ? "CONECTANDO" : freshEvent ? "ATIVIDADE RECENTE" : "AGUARDANDO MOVIMENTAÇÃO"}
          </span>
          <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw className={`mr-1.5 size-3.5 ${query.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Consultar
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-y border-border/60 py-3 text-xs text-muted-foreground">
        <span>API consultada: <strong className="text-foreground">{checked ? terminalDate(checked, timezone) : "—"}</strong></span>
        <span>Mercados consultados: <strong className="text-foreground">{snapshot?.marketsChecked ?? "—"}</strong></span>
        <span>Última operação a partir de {terminalMoney(minimum)}: <strong className="text-foreground">{last ? since(last) : "não observada"}</strong></span>
        <span>Próxima consulta: a cada 15s, com esta seção aberta e visível</span>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-muted-foreground">Buscando operações públicas atuais na Polymarket...</p>
      )}
      {query.isError && (
        <div role="alert" className="flex gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-rose-300" aria-hidden="true" />
          Não foi possível confirmar operações atuais. Os dados armazenados continuam históricos; não há feed ao vivo verificado.
        </div>
      )}
      {snapshot?.status === "partial" && (
        <p role="status" className="text-xs text-amber-300">
          Consulta parcial: páginas ou mercados não cobertos. Não representa todas as compras e vendas do CS2.
        </p>
      )}
      {snapshot && !fills.length && (
        <p className="rounded-lg border border-dashed border-border/70 p-4 text-sm text-muted-foreground">
          Nenhuma compra ou venda de {terminalMoney(minimum)} ou mais apareceu nas primeiras páginas dos mercados consultados. Isso não significa que não existam operações em outros mercados.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {fills.slice(0, expanded ? 20 : 6).map((fill) => {
          const market = byMarket.get(fill.conditionId);
          const official = market?.outcomes[fill.outcomeIndex];
          const discordant = official && official.trim().toLowerCase() !== fill.outcome.trim().toLowerCase();
          const outcome = discordant ? fill.outcome : official || fill.outcome;
          const quote = !discordant && market?.closed !== true
            ? market?.snapshotPrices[fill.outcomeIndex] : null;
          const snapshot = typeof quote === "number" && Number.isFinite(quote) ? quote : null;
          const name = market?.eventTitle || market?.question || `Mercado ${terminalShortId(fill.conditionId)}`;
          const eventUrl = market?.eventSlug ? `https://polymarket.com/event/${market.eventSlug}` : null;
          return (
            <article key={fill.key} className="min-w-0 rounded-xl border border-border/70 bg-background/55 p-4 transition-colors hover:border-foreground/20">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-sky-300">
                    {market?.question ? recordedMarketKind(market.question) : "Mercado não identificado"}
                  </p>
                  <h4 className="mt-1 text-lg font-bold leading-snug">{recordedAction(fill.side, outcome)}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">{name}</p>
                  {market?.question && market.question !== name && <p className="mt-1 text-xs text-muted-foreground">Mercado: {market.question}</p>}
                  {market?.marketType && <p className="mt-1 text-xs text-muted-foreground">Tipo: {market.marketType}</p>}
                </div>
                <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-bold ${fill.side === "BUY" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                  {fill.side === "BUY" ? "COMPRA" : "VENDA"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg bg-muted/30 p-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Resultado negociado</p>
                  <p className="mt-1 break-words font-semibold">{outcome}</p>
                  {discordant && <p className="text-xs text-amber-300">Verificar divergência de resultado entre fontes</p>}
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Valor / preço executado</p>
                  <p className="mt-1 text-lg font-black tabular-nums">{terminalMoney(fill.valueUsd)}</p>
                  <p className="text-xs text-muted-foreground">{(fill.price * 100).toFixed(1)}¢ por cota</p>
                  {snapshot != null && (
                    <p className="mt-1 text-xs text-sky-300">
                      Cotação consultada: {(snapshot * 100).toFixed(1)}¢
                      {" · "}Diferença: {((snapshot - fill.price) * 100) >= 0 ? "+" : ""}
                      {((snapshot - fill.price) * 100).toFixed(1)} pp
                    </p>
                  )}
                  {market?.closed && <p className="mt-1 text-xs text-amber-300">Mercado encerrado. Sem cotação ao vivo.</p>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono" title={fill.wallet}>{terminalShortId(fill.wallet)}</span>
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Clock3 className="size-3" aria-hidden="true" />{since(fill.at)} · {terminalDate(fill.at, timezone)}
                </span>
              </div>
              <MarketPriceTimeline conditionId={fill.conditionId} tokenId={fill.tokenId} at={fill.at} timezone={timezone} wallet={fill.wallet} />
              <div className="mt-3 flex flex-wrap gap-3 border-t border-border/60 pt-3 text-xs font-medium text-sky-300">
                <Link to="/pro-terminal/market-flow" hash={`market-${fill.conditionId}`}
                  className={friendlyAction}>Ver fluxo deste mercado <ArrowUpRight className="size-3.5"/></Link>
                <a href={`https://polygonscan.com/address/${fill.wallet}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
                  Ver carteira <ArrowUpRight className="size-3" aria-hidden="true" />
                </a>
                <a href={`https://polygonscan.com/tx/${fill.transactionHash}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
                  Transação <ExternalLink className="size-3" aria-hidden="true" />
                </a>
                {eventUrl && (
                  <a href={eventUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
                    Mercado <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {fills.length > 6 && (
        <Button size="sm" variant="outline" onClick={() => setExpanded((x) => !x)}>
          {expanded ? "Mostrar menos" : `Ver mais ${Math.min(14, fills.length - 6)} operações`}
        </Button>
      )}
      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Activity className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        Esta consulta é separada das operações gravadas pelo coletor. Ambas têm cobertura parcial; atualização da tela não garante captura de todas as operações.
      </p>
    </section>
  );
}
