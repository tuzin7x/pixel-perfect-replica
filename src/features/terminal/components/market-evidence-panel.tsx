import { lazy, Suspense, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { inspectTerminalMarket } from "@/lib/pro-terminal.functions";
import { terminalMoney, terminalPercent } from "@/lib/pro-terminal-view";
import { terminalPriceMarkers, type TerminalMarkerTrade } from "@/features/terminal/lib/terminal-price-markers";
import { terminalDate } from "./terminal-shared";

const MarketPriceHistoryChart = lazy(() => import("@/features/terminal/components/market-price-history-chart"));

export type TerminalMarketInspection = {
  conditionId: string;
  marketUrl: string;
  asOf: string;
  outcomes?: readonly [string, string];
  outcomeIndices?: readonly [number, number];
  teamIds?: readonly [string, string];
  history: readonly {
    at: string;
    knownAt?: string;
    midpoint1: number | null;
    midpoint2: number | null;
    tradeable: boolean;
  }[];
};

export function MarketEvidencePanel({
  matchId,
  team1,
  team2,
  timezone,
  onVerifiedMarket,
  markerTrades,
}: {
  matchId: string;
  team1: string;
  team2: string;
  timezone: string;
  markerTrades?: readonly TerminalMarkerTrade[];
  onVerifiedMarket: (market: TerminalMarketInspection | null) => void;
}) {
  const inspect = useServerFn(inspectTerminalMarket);
  const result = useMutation({
    mutationFn: () => inspect({ data: { matchId } }),
    onSuccess: (report) => onVerifiedMarket(report.status === "verified" ? report : null),
    onError: () => onVerifiedMarket(null),
  });
  const [limit, setLimit] = useState(12);
  const report = result.data?.status === "verified" ? result.data : null;
  const labels = {
    volume: "Volume de 15 min vs. 2h anteriores",
    concentration: "Concentração nas três maiores carteiras",
    timing: "Proximidade de notícias ou escalações",
    odds: "Desvio da linha de abertura",
  };
  return (
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Evidências do mercado</h3>
        <Button
          variant="outline"
          size="sm"
          disabled={result.isPending}
          onClick={() => result.mutate()}
        >
          {result.isPending ? "Consultando…" : "Consultar evidências"}
        </Button>
      </div>
      {result.isError && <p role="alert">Não foi possível consultar as evidências do mercado.</p>}
      {result.data?.status === "unlinked" && (
        <p className="text-sm text-muted-foreground">
          Mercado de vencedor da série sem vínculo verificável.
        </p>
      )}
      {report && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <strong>
              {report.assessment.score == null
                ? "Pontuação composta indisponível"
                : `${report.assessment.score}/100 · ${report.assessment.band}`}
            </strong>
            <a
              href={report.marketUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              Mercado de referência
            </a>
          </div>
          {report.archive && (
            <p className="text-sm">
              Mercado encerrado · volume total informado pela Polymarket{" "}
              {terminalMoney(report.archive.providerVolumeUsd)}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Recorte das carteiras armazenadas em {terminalDate(report.asOf, timezone)}. O radar
            exige os quatro componentes para calcular a pontuação.
          </p>
          <p className="text-sm">
            Cobertura de {report.assessment.coverage.components}/4 componentes ·{" "}
            {report.assessment.coverage.trades15m ?? "—"} operações de{" "}
            {report.assessment.coverage.wallets15m ?? "—"} carteiras em 15 min.
          </p>
          <p className="text-xs text-muted-foreground">
            Volume observado {terminalMoney(report.assessment.coverage.volume15m)} · compras{" "}
            {terminalMoney(report.assessment.coverage.buys15m)} · vendas{" "}
            {terminalMoney(report.assessment.coverage.sells15m)}. Validação estatística pendente.
          </p>
          <dl className="grid gap-x-5 gap-y-2 sm:grid-cols-2 text-sm">
            {Object.entries(report.assessment.components).map(([key, value]) => (
              <div key={key}>
                <dt className="text-muted-foreground">{labels[key as keyof typeof labels]}</dt>
                <dd>{value == null ? "Sem evidência suficiente" : `${Math.round(value)}/100`}</dd>
              </div>
            ))}
          </dl>
          <h4 className="font-semibold">Linha e profundidade registradas antes do jogo</h4>
          {report.history.filter((tick) => tick.midpoint1 != null && tick.midpoint2 != null)
            .length >= 2 && (
            <Suspense
              fallback={<p className="text-sm text-muted-foreground">Carregando gráfico…</p>}
            >
              <MarketPriceHistoryChart
                ticks={report.history}
                markers={terminalPriceMarkers(
                  report.conditionId,
                  Date.parse(report.asOf),
                  report.history,
                  markerTrades ?? [],
                )}
                team1={team1}
                team2={team2}
                timezone={timezone}
              />
            </Suspense>
          )}
          {!report.history.length ? (
            <p className="text-sm text-muted-foreground">
              Nenhum tick registrado para este mercado.
            </p>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr>
                    <th className="p-2" scope="col">
                      Observação
                    </th>
                    <th className="p-2" scope="col">
                      {team1}
                    </th>
                    <th className="p-2" scope="col">
                      {team2}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.history.slice(0, limit).map((tick, index) => (
                    <tr key={`${tick.at}:${index}`} className="border-t">
                      <td className="p-2">{terminalDate(tick.at, timezone)}</td>
                      <td className="p-2">
                        {terminalPercent(tick.midpoint1)} ·{" "}
                        {tick.depth1?.toLocaleString("pt-BR") ?? "—"} cotas · spread{" "}
                        {terminalPercent(tick.spread1)}
                      </td>
                      <td className="p-2">
                        {terminalPercent(tick.midpoint2)} ·{" "}
                        {tick.depth2?.toLocaleString("pt-BR") ?? "—"} cotas · spread{" "}
                        {terminalPercent(tick.spread2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">
                Preços médios entre compra e venda e profundidade até 1¢ acima da menor oferta de
                venda. Até 60 observações recentes.
              </p>
            </div>
          )}
          {report.history.length > limit && (
            <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + 12)}>
              Ver mais observações
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
