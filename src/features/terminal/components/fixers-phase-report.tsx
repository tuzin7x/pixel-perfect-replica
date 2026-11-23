import { useMemo, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { terminalMoney } from "@/lib/pro-terminal-view";
import { terminalDate, WalletLink } from "./terminal-shared";
import { conditionKey } from "@/lib/terminal-market-links";
import type { TerminalMarketInspection } from "./market-evidence-panel";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";
import type { ObservedMarketTrade } from "../lib/live-market-board";
import {
  buildFixersPhaseReport,
  type FixersPhase,
  type FixersPhaseReport as Phase,
} from "../lib/fixers-phase-report";

type Props = {
  conditionId: string;
  marketName: string;
  scheduledAt: string;
  matchStatus: string;
  trades: readonly ObservedMarketTrade[];
  movements: readonly LargeMovement[];
  asOf: number;
  timezone: string;
  minUsd: number;
  inspection?: TerminalMarketInspection | null | undefined;
};

function ReportSection({ number, title, children }: {
  number: number; title: string; children: ReactNode;
}) {
  return <div className="space-y-1.5">
    <h5 className="text-sm font-bold"><span className="mr-2 text-emerald-400">{number}.</span>{title}</h5>
    <div className="text-sm leading-relaxed text-muted-foreground">{children}</div>
  </div>;
}
function State({ phase }: { phase: Phase }) {
  if (phase.score === null) {
    return <span className="text-xs font-semibold text-muted-foreground">Sem pontuação · cobertura limitada</span>;
  }
  return (
    <span className="text-sm font-bold tabular-nums">
      {phase.score}/100 · intensidade {phase.verdict}
    </span>
  );
}

export function FixersPhaseReport({
  conditionId, marketName, scheduledAt, matchStatus, trades, movements, asOf, timezone, minUsd, inspection,
}: Props) {
  const [phase, setPhase] = useState<FixersPhase | null>(null);
  const verifiedPrice = inspection &&
    conditionKey(inspection.conditionId) === conditionKey(conditionId) ? inspection : null;
  const report = useMemo(() => buildFixersPhaseReport({
    conditionId, scheduledAt, matchStatus, trades, movements, asOf, minUsd,
    priceHistory: verifiedPrice?.history ?? [],
    priceOutcomes: verifiedPrice?.outcomes,
  }), [conditionId, scheduledAt, matchStatus, trades, movements, asOf, minUsd, verifiedPrice]);
  const active = report.phases.find(item => item.phase === phase) ?? report.current;
  return (
    <section className="space-y-4" aria-label="Relatório cronológico de suspeita do mercado">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Fixers · relatório de evidências</p>
        <h3 className="text-xl font-extrabold tracking-tight">Como a análise mudou durante a partida?</h3>
        <p className="text-sm text-muted-foreground">
          Histórico observado de <strong className="text-foreground">{marketName}</strong>, separado das previsões oficiais.
          Cada atualização reconstrói o índice usando operações hoje disponíveis e seus horários registrados; não representa tudo o que era conhecido naquela etapa.
        </p>
      </div>
      {!report.phases.length ? (
        <Card className="p-4 text-sm text-muted-foreground">
          Ainda não é possível construir uma linha do tempo: falta horário válido, mercado confirmado ou dados de coleta.
        </Card>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Selecionar etapa do mercado">
            {report.phases.map(item => (
              <button key={item.phase} type="button" aria-pressed={active?.phase === item.phase}
                onClick={() => setPhase(item.phase)}
                className={"min-w-0 rounded-xl border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
                  (active?.phase === item.phase ? "border-emerald-400/60 bg-emerald-500/10" : "border-border bg-card hover:bg-muted/40")}>
                <span className="block text-sm font-bold">{item.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {item.trades} operação(ões) observada(s)
                </span>
                <span className="mt-2 block"><State phase={item} /></span>
              </button>
            ))}
          </div>
          {active && (
            <Card className="space-y-4 overflow-hidden rounded-2xl p-4 sm:p-5">
              <div className="flex flex-wrap justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h4 className="text-base font-bold">{active.title}</h4>
                  <p className="text-xs text-muted-foreground">
                    {terminalDate(active.from, timezone)} até {terminalDate(active.until, timezone)} · horário de referência agendado
                  </p>
                </div>
                <div className="text-right">
                  <State phase={active} />
                  <p className="text-xs text-muted-foreground">
                    {active.scoreChange === null ? "Variação sem comparação suficiente" :
                      active.scoreChange > 0 ? "+" + active.scoreChange + " pontos frente à etapa anterior" :
                      active.scoreChange < 0 ? active.scoreChange + " pontos frente à etapa anterior" :
                      "Índice estável frente à etapa anterior"}
                  </p>
                </div>
              </div>
              <ReportSection number={1} title="Situação atual (fatos confirmados na amostra)">
                <div className="grid gap-2 sm:grid-cols-3">
                  <p>Volume operado: <strong className="text-foreground">{terminalMoney(active.grossUsd)}</strong></p>
                  <p>Compras: <strong className="text-foreground">{terminalMoney(active.buysUsd)}</strong></p>
                  <p>Vendas: <strong className="text-foreground">{terminalMoney(active.sellsUsd)}</strong></p>
                </div>
                <p>Carteiras distintas identificadas: {active.wallets}.{" "}
                  {active.lead
                    ? `${active.lead.outcome} concentra ${active.lead.percentage.toFixed(1)}% das compras observadas nesta etapa.`
                    : "Não há proporção por lado suficientemente verificável nesta etapa."}
                </p>
                <p>
                  {active.price
                    ? `Preço histórico verificado de ${active.price.outcome}: ${active.price.fromCents.toFixed(1)}¢ → ${active.price.toCents.toFixed(1)}¢ (${active.price.changePp >= 0 ? "+" : ""}${active.price.changePp.toFixed(1)} pp).`
                    : "Preço/odd histórico indisponível para esta etapa. Consulte as evidências do mercado para verificar a série."}
                  {" "}A cotação histórica não equivale ao preço executável atual.
                </p>
              </ReportSection>
              <ReportSection number={2} title="Movimentações detectadas">
                {!active.events.length && <p>Nenhum evento relevante foi identificado nos registros recuperados desta etapa.</p>}
                <ul className="space-y-2">
                  {active.events.map(event => (
                    <li key={event.id} className="rounded-lg border border-border/70 bg-background/30 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-foreground">{event.title}</strong>
                        <span className="text-xs">{terminalDate(event.at, timezone)}</span>
                      </div>
                      <p className="mt-1">{event.fact} · {marketName}</p>
                      {event.walletAddress && <p className="mt-1 text-xs">
                        Carteira: <WalletLink address={event.walletAddress}>{event.walletAddress.slice(0, 6)}…{event.walletAddress.slice(-4)}</WalletLink>
                      </p>}
                      {!event.walletAddress && event.walletId && (
                        <p className="mt-1 text-xs">Carteira vinculada, endereço público não confirmado nesta amostra.</p>
                      )}
                      <p className="mt-1 text-xs">{event.meaning}</p>
                    </li>
                  ))}
                </ul>
              </ReportSection>
              <ReportSection number={3} title="Interpretação baseada em evidências">
                <ul className="list-disc space-y-1 pl-4">
                  {active.explanation.slice(0, -1).map((line, i) => <li key={i}>{line}</li>)}
                </ul>
              </ReportSection>
              <ReportSection number={4} title="Impacto no índice">
                <p>{active.scoreChange === null
                  ? "Não existe uma pontuação anterior comparável com cobertura suficiente."
                  : active.scoreChange > 0
                    ? `Os sinais acumulados elevaram o índice em ${active.scoreChange} ponto(s).`
                    : active.scoreChange < 0
                      ? `A combinação dos registros reduziu o índice em ${Math.abs(active.scoreChange)} ponto(s).`
                      : "Os novos registros não alteraram a pontuação do índice."}</p>
                <p>{active.explanation.at(-1)}</p>
              </ReportSection>
              <ReportSection number={5} title="Conclusão atual">
                <p className="font-semibold text-foreground">
                  {active.verdict === "insuficiente"
                    ? "Sem veredito por falta de cobertura confiável."
                    : `Intensidade de sinais ${active.verdict} (${active.score}/100).`}
                </p>
                <p>
                  Este índice experimental mede combinações de eventos observados ao longo da amostra.
                  Não corresponde à probabilidade de manipulação nem demonstra culpa de qualquer equipe ou carteira.
                  Operações financeiras isoladas não são prova de match-fixing.
                </p>
              </ReportSection>
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold">Cobertura e limitações desta análise</summary>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {active.coverage.map(item => <li key={item}>{item}</li>)}
                </ul>
              </details>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
