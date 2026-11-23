import { useMemo, useState } from "react";
import { Activity, ArrowUpRight, BarChart3, Radar, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { terminalMoney, terminalNumber, terminalShortId, terminalTradeValue, terminalWalletName } from "@/lib/pro-terminal-view";
import { conditionKey } from "@/lib/terminal-market-links";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";
import {
  projectLiveMarket,
  type ObservedMarketTrade,
  type WindowFlow,
} from "@/features/terminal/lib/live-market-board";
import { terminalDate, WalletLink } from "./terminal-shared";
import { FixersPhaseReport } from "./fixers-phase-report";
import type { TerminalMarketInspection } from "./market-evidence-panel";

type ReadState = "loading" | "error" | "ready" | "unlinked";
type Props = {
  conditions: readonly string[];
  marketNames: ReadonlyMap<string, string>;
  trades: readonly ObservedMarketTrade[];
  movements: readonly LargeMovement[];
  asOf: number;
  timezone: string;
  minUsd: number;
  state: ReadState;
  scheduledAt: string;
  matchStatus: string;
  inspection?: TerminalMarketInspection | null;
  anomalyScore?: number | null | undefined;
};

function FlowWindowCard({ flow }: { flow: WindowFlow }) {
  const leaders = flow.leaders.slice(0, 2);
  const best = leaders[0];
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-background/50 p-3">
      <p className="text-xs font-medium text-muted-foreground">Últimos {flow.minutes} min</p>
      <p className="mt-1 truncate text-sm font-bold">
        {best ? `${best.name} · ${best.percent.toFixed(0)}% das compras` :
          flow.buyCount ? "Valores não verificáveis" : "Sem compras no recorte"}
      </p>
      <div role="img" aria-label={best ?
        `Participação de ${best.name} no volume de compras observado: ${best.percent.toFixed(0)}%` :
        "Participação indisponível"} className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-muted">
        {best && <div className="bg-emerald-400" style={{ width: `${best.percent}%` }} />}
        {leaders[1] && <div className="bg-rose-400" style={{ width: `${leaders[1].percent}%` }} />}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {flow.buyUsd === null ? "Volume incompleto" : `${terminalMoney(flow.buyUsd)} em compras`}
        {" · "}{flow.tradeCount} operações consultadas
      </p>
    </div>
  );
}

export function LiveMatchBoard({
  conditions, marketNames, trades, movements, asOf, timezone, minUsd, state, anomalyScore,
  scheduledAt, matchStatus, inspection,
}: Props) {
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = chosen && conditions.includes(chosen) ? chosen : conditions[0] ?? null;
  const snapshot = useMemo(
    () => selected ? projectLiveMarket(trades, selected, asOf, movements) : null,
    [trades, selected, asOf, movements],
  );
  const headline = snapshot?.windows[2]?.leaders[0] ?? null;
  const score = terminalNumber(anomalyScore);
  const latest = snapshot?.recent[0];
  const lastPrice = latest ? terminalNumber(latest.price) : null;
  const executedCents = lastPrice !== null && lastPrice > 0 && lastPrice <= 1 ? lastPrice * 100 : null;

  return (
    <section className="space-y-4" aria-label="Monitor de dinheiro da partida">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-400">
            <Activity className="size-4" aria-hidden="true" /> Movimento de mercado
          </p>
          <h3 className="mt-1 text-xl font-black tracking-tight sm:text-2xl">O que o dinheiro está fazendo?</h3>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Acompanhe o fluxo registrado por resultado, mercado ou mapa, com carteiras relevantes e eventos verificados.
            A análise de anomalias é separada das previsões oficiais do Bot 7x.
          </p>
        </div>
        {score !== null && score >= 0 && score <= 100 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-right">
            <p className="text-xs text-amber-200">Score de anomalia registrado</p>
            <p className="text-2xl font-black tabular-nums text-amber-200">{score}/100</p>
            <p className="text-xs text-muted-foreground">Não é probabilidade de fraude</p>
          </div>
        )}
      </div>

      {conditions.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Selecionar mercado da partida">
          {conditions.map((id, index) => (
            <button
              key={id}
              type="button"
              aria-pressed={selected === id}
              className={`min-h-11 min-w-0 max-w-full rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selected === id
                ? "border-emerald-400 bg-emerald-400/10 text-foreground"
                : "border-border/70 bg-card text-muted-foreground hover:bg-muted"}`}
              onClick={() => setChosen(id)}
            >
              <span className="block max-w-72 truncate font-semibold" title={marketNames.get(conditionKey(id)) ?? undefined}>
                {marketNames.get(conditionKey(id)) ?? `Mercado verificado ${index + 1}`}
              </span>
              <span className="text-xs opacity-75">{selected === id ? "Selecionado" : "Ver atividade"}</span>
            </button>
          ))}
        </div>
      )}

      {state === "unlinked" && (
        <Card className="rounded-2xl p-5 text-sm text-muted-foreground">
          Ainda não há mercado com vínculo confirmado para esta partida. Use a consulta de evidências
          abaixo para verificar um mercado antes de associar operações às equipes.
        </Card>
      )}
      {state === "loading" && (
        <p role="status" className="rounded-xl border p-4 text-sm text-muted-foreground">
          Carregando operações verificadas deste mercado…
        </p>
      )}
      {state === "error" && (
        <p role="alert" className="rounded-xl border border-destructive/50 p-4 text-sm text-destructive">
          Não foi possível atualizar as operações. Os números anteriores não são apresentados como atuais.
        </p>
      )}

      {state === "ready" && snapshot && selected && (
        <>
          <Card className="overflow-hidden rounded-2xl border-emerald-500/30 bg-[#0d1818] p-0">
            <div className="border-b border-emerald-500/15 p-4 sm:p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Maior volume de compras identificado · últimos 15 min
              </p>
              <p className="mt-2 break-words text-xl font-extrabold leading-snug sm:text-2xl">
                {headline ? headline.name : "Sem liderança de compras verificável"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {headline
                  ? `${terminalMoney(headline.usd)} · ${headline.percent.toFixed(0)}% das compras do recorte consultado`
                  : "Não há dados suficientes para atribuir um lado ao fluxo."}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Mercado: {marketNames.get(conditionKey(selected)) ?? terminalShortId(selected)}</span>
                {snapshot.lastTradeAt && <span>Última operação registrada: {terminalDate(snapshot.lastTradeAt, timezone)}</span>}
                {executedCents !== null && <span>Último preço executado: {executedCents.toFixed(1)}¢ (não é odd atual)</span>}
              </div>
            </div>
            <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
              <div className="rounded-xl border border-emerald-500/15 bg-background/30 p-4">
                <h4 className="font-bold">Por que este mercado merece atenção?</h4>
                <ul className="mt-3 space-y-2 text-sm leading-relaxed">
                  <li>• {snapshot.largeMoves
                    ? `${snapshot.largeMoves} padrão(ões) de grande movimentação identificados no recorte.`
                    : "Nenhuma grande movimentação qualificada nos dados consultados."}</li>
                  <li>• {snapshot.sideSwitches
                    ? `${snapshot.sideSwitches} movimento(s) de troca de lado observados. Motivo desconhecido.`
                    : "Sem troca de lado confirmada na amostra disponível."}</li>
                  <li>• {snapshot.concentration !== null
                    ? `Uma carteira representa ${snapshot.concentration.toFixed(0)}% das compras com valores verificáveis nos últimos 15 min.`
                    : "Concentração de uma carteira não calculável com segurança neste recorte."}</li>
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">
                  Padrões e alertas não demonstram manipulação, informação privilegiada ou quem vencerá.
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-background/30 p-4">
                <h4 className="flex items-center gap-2 font-bold"><Wallet className="size-4 text-amber-300" /> Carteiras em destaque</h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  Movimentos que atingem o limiar configurado de {terminalMoney(minUsd)} no mesmo mercado.
                </p>
                {!snapshot.notableWallets.length && (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Nenhuma carteira qualificada neste recorte. Não atribuímos o rótulo “elite” sem histórico validado.
                  </p>
                )}
                <ul className="mt-2 divide-y divide-border/60">
                  {snapshot.notableWallets.slice(0, 3).map((wallet) => (
                    <li key={wallet.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div className="min-w-0">
                        {wallet.address ? (
                          <WalletLink address={wallet.address}>
                            {terminalWalletName({ address: wallet.address, alias: wallet.alias })}
                          </WalletLink>
                        ) : <span className="text-muted-foreground">Carteira sem endereço verificável</span>}
                        <p className="text-xs text-muted-foreground">{wallet.tradeCount} operação(ões) nesta amostra</p>
                      </div>
                      <strong className="tabular-nums">
                        {wallet.observedUsd === null ? "Volume incompleto" : terminalMoney(wallet.observedUsd)}
                      </strong>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3" aria-label="Compras observadas por intervalo">
            {snapshot.windows.map((flow) => <FlowWindowCard key={flow.minutes} flow={flow} />)}
          </div>

          <FixersPhaseReport
            key={selected}
            conditionId={selected}
            marketName={marketNames.get(conditionKey(selected)) ?? terminalShortId(selected)}
            scheduledAt={scheduledAt}
            matchStatus={matchStatus}
            trades={trades}
            movements={movements}
            asOf={asOf}
            timezone={timezone}
            minUsd={minUsd}
            inspection={inspection}
          />

          <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-bold"><BarChart3 className="size-4 text-primary" /> Últimas operações públicas</h4>
              <p className="text-xs text-muted-foreground">
                Consulta: {terminalDate(new Date(asOf).toISOString(), timezone)}
              </p>
            </div>
            {!snapshot.recent.length && (
              <p className="text-sm text-muted-foreground">Nenhuma operação encontrada neste mercado e recorte.</p>
            )}
            <ul className="divide-y divide-border/70">
              {snapshot.recent.map((trade) => (
                <li key={trade.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <div className="min-w-0">
                    <span className={trade.side === "BUY" ? "font-bold text-emerald-400" : "font-bold text-rose-300"}>
                      {trade.side === "BUY" ? "Compra" : trade.side === "SELL" ? "Venda" : "Operação"}
                    </span>{" · "}<span className="break-words">{trade.outcome || "Resultado não identificado"}</span>
                    <p className="text-xs text-muted-foreground">{terminalDate(trade.timestamp, timezone)}</p>
                  </div>
                  <span className="font-semibold tabular-nums">{terminalMoney(terminalTradeValue(trade))}</span>
                  <div className="hidden min-w-0 text-right text-xs text-muted-foreground sm:block">
                    {trade.wallet && /^0x[0-9a-f]{40}$/i.test(trade.wallet.address)
                      ? <WalletLink address={trade.wallet.address}>{terminalWalletName(trade.wallet)} <ArrowUpRight className="inline size-3" /></WalletLink>
                      : "Carteira não identificada"}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Radar className="mt-0.5 size-4 shrink-0" />
            Recorte limitado às operações carregadas (até 200 por mercado). As barras medem apenas compras
            observadas, não o livro completo nem posições abertas. Preços executados não são cotações atuais.
            {snapshot.limited && " O limite de 200 linhas foi alcançado: os totais podem estar incompletos."}
          </p>
        </>
      )}
    </section>
  );
}
