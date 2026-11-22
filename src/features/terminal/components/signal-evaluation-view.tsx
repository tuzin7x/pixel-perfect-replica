import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { terminalKeys, terminalMoney, terminalPercent } from "@/lib/pro-terminal-view";
import { evaluateTerminalSignalHistory } from "@/lib/terminal-signals.functions";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalSelect, TerminalState, terminalDate } from "./terminal-shared";

const SignalReturnChart = lazy(() => import("./signal-return-chart"));
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const formatError = (value: number | null) => (value === null ? "—" : decimal.format(value));

export function SignalEvaluationView() {
  const [period, setPeriod] = useState("30");
  const { timezone } = useTerminalPreferences();
  const evaluate = useServerFn(evaluateTerminalSignalHistory);
  const query = useQuery({
    queryKey: [...terminalKeys.all, "signals", "evaluation", period],
    queryFn: () => evaluate({ data: { period: Number(period) } }),
    staleTime: 30_000,
    meta: { persist: false },
  });
  const result = query.isError ? undefined : query.data;
  const ready = result?.status === "ready" ? result : null;
  const report = ready?.report;
  const comparisons = report?.calibration.filter((bucket) => bucket.n > 0) ?? [];

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Avaliação dos sinais</h1>
      <p className="text-sm text-muted-foreground">
        Pesquisa com o primeiro registro de cada partida no período e o resultado oficial
        correspondente.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <TerminalSelect label="Período de registro" value={period} onChange={setPeriod}>
          <option value="7">7 dias</option>
          <option value="30">30 dias</option>
          <option value="90">90 dias</option>
        </TerminalSelect>
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Atualizar
        </Button>
      </div>
      <TerminalState
        loading={query.isPending}
        error={query.isError}
        empty={false}
        noun="a avaliação dos sinais"
      />
      {result?.status === "unavailable" && (
        <p role="status" className="text-sm text-muted-foreground">
          Armazenamento dos sinais ainda indisponível neste ambiente.
        </p>
      )}
      {result?.status === "limit" && (
        <p role="status" className="text-sm text-muted-foreground">
          O período excede {result.limit} registros. Escolha um período menor para avaliar a amostra
          completa.
        </p>
      )}
      {ready && report && (
        <>
          <p className="text-xs text-muted-foreground">
            {terminalDate(ready.from, timezone)} a {terminalDate(ready.through, timezone)} ·{" "}
            {ready.version}
          </p>
          <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Cobertura</h2>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
              {[
                ["Registrados", report.recorded],
                ["Comparados", report.evaluated],
                ["Pendentes", report.pending],
                ["Excluídos", report.excluded],
                ["Adicionais na mesma partida", report.duplicates],
              ].map(([label, count]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {report.hitRate === null ? (
            <p className="text-sm text-muted-foreground">
              Ainda não há resultados oficiais comparáveis no período.
            </p>
          ) : (
            <Card className="space-y-3 p-4">
              <h2 className="font-semibold">Comparação com o preço de abertura</h2>
              <p className="text-sm">
                O lado do sinal venceu {report.hits} de {report.evaluated} partidas (
                {terminalPercent(report.hitRate)}).
                {report.hitRateCi && (
                  <>
                    {" "}
                    IC 95% de {terminalPercent(report.hitRateCi.lo)} a{" "}
                    {terminalPercent(report.hitRateCi.hi)}.
                  </>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                Preços médios normalizados dos dois lados nas mesmas partidas. Valores menores
                indicam menor erro.
              </p>
              <table className="w-full max-w-lg text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="py-2">
                      Métrica
                    </th>
                    <th scope="col">Sinal</th>
                    <th scope="col">Abertura</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b">
                    <th scope="row" className="py-2 font-medium">
                      Brier Score
                    </th>
                    <td>{formatError(report.signalBrier)}</td>
                    <td>{formatError(report.openingBrier)}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-2 font-medium">
                      Log Loss
                    </th>
                    <td>{formatError(report.signalLogLoss)}</td>
                    <td>{formatError(report.openingLogLoss)}</td>
                  </tr>
                </tbody>
              </table>
            </Card>
          )}
          {!!comparisons.length && (
            <Card className="space-y-2 p-4">
              <h2 className="font-semibold">Calibração dos preços do sinal</h2>
              <div className="overflow-x-auto">
                <table className="w-full max-w-xl text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-2">
                        Faixa
                      </th>
                      <th scope="col">Partidas</th>
                      <th scope="col">Preço médio</th>
                      <th scope="col">Vitórias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisons.map((bucket) => (
                      <tr key={bucket.lo} className="border-b last:border-0">
                        <th scope="row" className="py-2 font-medium">
                          {terminalPercent(bucket.lo)} a {terminalPercent(bucket.hi)}
                        </th>
                        <td>{bucket.n}</td>
                        <td>{terminalPercent(bucket.meanPrice)}</td>
                        <td>{terminalPercent(bucket.hitRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Simulação de stake fixa</h2>
            {report.paper ? (
              <>
                <p className="text-sm">
                  {report.paper.n} entradas hipotéticas de US$ 1 na melhor oferta de venda
                  registrada. Total simulado de {terminalMoney(report.paper.stakeUsd)}. Resultado
                  bruto {terminalMoney(report.paper.pnlUsd)} · ROI bruto{" "}
                  {terminalPercent(report.paper.roi)}.
                </p>
                <p className="text-xs text-muted-foreground">
                  Estimativa sem taxas, slippage ou garantia de execução.
                </p>
                <Suspense fallback={<p role="status">Carregando o gráfico...</p>}>
                  <SignalReturnChart curve={report.paper.curve} timezone={timezone} />
                </Suspense>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Simulação bruta disponível a partir de 150 resultados comparáveis.
              </p>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
