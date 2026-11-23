import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  readTerminalMarketIdentities, readTerminalPublicWalletPositions,
} from "@/lib/pro-terminal.functions";
import { terminalMoney } from "@/lib/pro-terminal-view";
import { TerminalSelect, terminalDate } from "./terminal-shared";

const marketId = (id: unknown): id is string =>
  typeof id === "string" && /^0x[0-9a-f]{64}$/i.test(id);

/** User-triggered CURRENT position snapshot for any CS2 market observed in
 * this tracked wallet. This is never a historical or official account balance.
 */
export function WalletCurrentHoldings({
  wallet, conditions, timezone,
}: {
  wallet: string;
  conditions: readonly string[];
  timezone: string;
}) {
  const markets = useMemo(() =>
    [...new Set(conditions.filter(marketId).map(x => x.toLowerCase()))].slice(0, 60),
    [conditions]);
  const [selected, setSelected] = useState("");
  const active = markets.includes(selected) ? selected : (markets[0] ?? "");
  const [requested, setRequested] = useState<string | null>(null);
  const snapshotFn = useServerFn(readTerminalPublicWalletPositions);
  const identityFn = useServerFn(readTerminalMarketIdentities);
  // Source-verified market names, limited to 20 identities per Gamma request.
  // This fetches metadata only, not wallet positions.
  const topIds = markets.slice(0, 20);
  const marketLabels = useQuery({
    queryKey: ["pro-terminal", "wallet-market-labels", ...topIds],
    queryFn: () => identityFn({ data: { conditionIds: topIds } }),
    enabled: topIds.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const names = new Map((marketLabels.data ?? []).map(m => [
    m.conditionId, m.question ?? m.eventTitle,
  ]));
  const query = useQuery({
    queryKey: ["pro-terminal", "wallet-current-holdings", wallet, requested],
    enabled: requested != null && markets.includes(requested),
    queryFn: async () => {
      const conditionId = requested!;
      const [snapshot, identities] = await Promise.all([
        snapshotFn({ data: { wallet, conditionId } }),
        identityFn({ data: { conditionIds: [conditionId] } }).catch(() => []),
      ]);
      return { snapshot, identity: identities.find(m => m.conditionId === conditionId) ?? null };
    },
    retry: false, staleTime: 45_000, refetchOnWindowFocus: false,
  });
  const ready = query.data && query.data.snapshot.conditionId === active &&
    query.data.snapshot.wallet === wallet.toLowerCase();
  const data = ready ? query.data : null;
  const shares = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

  return (
    <Card className="space-y-3 border-sky-500/25 p-4">
      <div>
        <h3 className="font-semibold">Posições públicas atuais por mercado</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Escolha um mercado negociado por esta carteira e consulte a Polymarket Data API v2.
          Sem chave privada, sem envio de ordens e sem inferir o inventário no instante de cada operação.
        </p>
      </div>
      {markets.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum mercado com identidade verificável neste recorte.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1">
            <TerminalSelect label="Mercado negociado" value={active} onChange={setSelected}>
              {markets.map((id) => (
                <option key={id} value={id}>
                  {names.get(id)
                    ? `${names.get(id)!.slice(0, 105)} · ${id.slice(0, 10)}…`
                    : `${id.slice(0, 12)}…${id.slice(-8)}`}
                </option>
              ))}
            </TerminalSelect>
          </div>
          <Button
            size="sm" variant="outline" disabled={query.isFetching}
            onClick={() => {
              if (requested === active) void query.refetch();
              else setRequested(active);
            }}
          >
            <RefreshCw className={`mr-2 size-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            {requested === active ? "Atualizar consulta" : "Consultar posições"}
          </Button>
        </div>
      )}
      {query.isPending && requested === active && (
        <p role="status" className="text-xs text-muted-foreground">Consultando posições da carteira…</p>
      )}
      {query.isError && requested === active && (
        <p role="alert" className="text-xs text-amber-300">
          Não foi possível consultar as posições. Isso não equivale a posição zerada.
        </p>
      )}
      {data && (
        <div className="space-y-3 border-t border-border/60 pt-3">
          <div className="space-y-1">
            <p className="text-sm font-semibold">
              {data.identity?.eventTitle ?? "Partida não identificada na fonte Gamma"}
            </p>
            <p className="text-xs text-muted-foreground">
              {data.identity?.question ?? "Mercado identificado pelo condition ID"}
              {data.identity?.marketType ? ` · ${data.identity.marketType}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Posições consultadas em {terminalDate(data.snapshot.checkedAt, timezone)}
              {" · "} {data.snapshot.pagesRead} página(s)
            </p>
            {data.identity?.eventSlug && (
              <a href={`https://polymarket.com/event/${data.identity.eventSlug}`}
                target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline">
                Abrir evento na Polymarket <ExternalLink className="size-3" aria-hidden="true"/>
              </a>
            )}
          </div>
          {data.snapshot.status === "partial" ? (
            <p role="status" className="text-xs text-amber-300">
              Consulta parcial. Dados incompletos ou duplicados impedem afirmar que uma posição ausente vale zero.
            </p>
          ) : data.snapshot.positions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma posição aberta retornada neste mercado. Mercados inativos podem ficar fora da fonte:
              isso não comprova que a carteira encerrou sua exposição.
            </p>
          ) : null}
          {data.snapshot.positions.length > 0 && (
            <div className="space-y-2" aria-label="Posições retornadas pela Polymarket">
              <div className="hidden grid-cols-[minmax(0,1fr)_140px_140px] gap-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:grid">
                <span>Resultado</span><span className="text-right">Cotas</span>
                <span className="text-right">Valor atual (API)</span>
              </div>
              {data.snapshot.positions.map(position => (
                <div key={position.tokenId}
                  className="grid gap-3 rounded-xl border border-border/50 bg-background/70 p-4 sm:grid-cols-[minmax(0,1fr)_140px_140px] sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {position.outcome || `Resultado ${position.outcomeIndex}`}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {position.redeemable
                        ? "Resgatável: não representa necessariamente uma posição ativa"
                        : "Posição retornada no momento da consulta"}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-sm font-bold tabular-nums">{shares(position.currentShares)} cotas</p>
                    <p className="text-[11px] text-muted-foreground sm:hidden">Quantidade consultada</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-base font-bold tabular-nums">{terminalMoney(position.currentValueUsd)}</p>
                    <p className="text-[11px] text-muted-foreground">Valor retornado, não P&L</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Isto é um snapshot atual da API, não prova de posse no horário do alerta.
            A API pode omitir mercados inativos, e transferências ou operações fora da amostra
            não estão reconstruídas. Não é P&L oficial nem confirmação de hedge.
          </p>
        </div>
      )}
    </Card>
  );
}
