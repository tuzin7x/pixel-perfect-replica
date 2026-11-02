import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, SectionTitle } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { backtestQuery, predictionsQuery } from "@/lib/queries";
import { formatDateTime, formatPct } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/historico")({
  head: () => ({
    meta: [
      { title: "Histórico e backtest — CS2 Intelligence" },
      { name: "description", content: "Avaliação real das previsões: Brier Score, Log Loss, taxa de acerto e calibração." },
      { property: "og:title", content: "Histórico e backtest — CS2 Intelligence" },
      { property: "og:description", content: "Avaliação real das previsões do modelo." },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(backtestQuery), context.queryClient.ensureQueryData(predictionsQuery)]),
  component: History,
});

const METRICS = [
  { name: "Brier Score", text: "Erro quadrático médio entre probabilidade e resultado. Quanto menor, melhor; 0,25 equivale a sempre prever 50%." },
  { name: "Log Loss", text: "Penaliza fortemente previsões confiantes que erram. Quanto menor, melhor." },
  { name: "Taxa de acerto", text: "Proporção de partidas em que o lado com mais de 50% venceu." },
  { name: "Calibração", text: "Compara a probabilidade prevista com a frequência real de vitórias em cada faixa." },
];

function History() {
  const { data: backtests } = useSuspenseQuery(backtestQuery);
  const { data: predictions } = useSuspenseQuery(predictionsQuery);
  const resolved = predictions.filter((p) => p.resolved_at);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Avaliação"
        title="Histórico e backtest"
        description="Cada previsão é registrada antes da partida e não pode ser alterada. Treino e teste são separados cronologicamente."
      />

      <div className="mb-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {METRICS.map((m) => (
          <Card key={m.name} className="p-4">
            <p className="label-caps mb-2 text-primary">{m.name}</p>
            <p className="text-sm text-muted-foreground">{m.text}</p>
          </Card>
        ))}
      </div>

      <section className="mb-8">
        <SectionTitle title="Resultados de backtest" />
        {backtests.length === 0 ? (
          <EmptyState title="Nenhum backtest executado" description="Não há previsões comparadas com resultados reais ainda. Nenhuma taxa de acerto é exibida sem amostra." />
        ) : (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Avaliado em</TableHead>
                  <TableHead>Modelo</TableHead>
                  <TableHead className="text-right">Amostra</TableHead>
                  <TableHead className="text-right">Brier</TableHead>
                  <TableHead className="text-right">Log Loss</TableHead>
                  <TableHead className="text-right">Acerto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backtests.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>{formatDateTime(b.evaluated_at)}</TableCell>
                    <TableCell>{b.model_version_id}</TableCell>
                    <TableCell className="tabular text-right">{b.sample_size}</TableCell>
                    <TableCell className="tabular text-right">{b.brier?.toFixed(4) ?? "—"}</TableCell>
                    <TableCell className="tabular text-right">{b.log_loss?.toFixed(4) ?? "—"}</TableCell>
                    <TableCell className="tabular text-right">{formatPct(b.accuracy)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle title="Previsões registradas" right={<span className="tabular text-xs text-muted-foreground">{predictions.length} total · {resolved.length} resolvidas</span>} />
        {predictions.length === 0 && <EmptyState title="Nenhuma previsão registrada" />}
      </section>
    </AppShell>
  );
}
