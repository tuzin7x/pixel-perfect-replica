import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, SectionTitle } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { backtestQuery, predictionsQuery, eloReportQuery } from "@/lib/queries";
import { formatDateTime, formatPct } from "@/lib/format";
import { PickPolicyCard } from "@/components/pick-policy-card";

export const Route = createFileRoute("/_authenticated/historico")({
  head: () => ({
    meta: [
      { title: "Histórico e teste retroativo — 7x Intelligence" },
      { name: "description", content: "Avaliação real das previsões: Brier Score, Log Loss, taxa de acerto e calibração." },
      { property: "og:title", content: "Histórico e teste retroativo — 7x Intelligence" },
      { property: "og:description", content: "Avaliação real das previsões do modelo." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(backtestQuery), context.queryClient.ensureQueryData(predictionsQuery), context.queryClient.ensureQueryData(eloReportQuery)]),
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
  const { data: elo } = useSuspenseQuery(eloReportQuery);
  const resolved = predictions.filter((p) => p.resolved_at);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Avaliação"
        title="Histórico e teste retroativo"
        description="Cada previsão é registrada antes da partida e não pode ser alterada. Treino e teste são separados cronologicamente."
      />

      <PickPolicyCard />

      <Card className="mb-7 space-y-2 p-4">
        <p className="text-sm font-semibold">Partidas anteriores de 2026 · todas as equipes</p>
        <p className="text-xs text-muted-foreground">
          Consulte os placares históricos de todas as equipes e torneios
          presentes na PandaScore. A importação avançará pelas páginas do
          ano e não altera as previsões já registradas.
        </p>
        <Link to="/partidas-anteriores"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline sm:min-h-0">
          Ver resultados de 2026
        </Link>
      </Card>

      <div className="mb-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {METRICS.map((m) => (
          <Card key={m.name} className="p-4">
            <p className="label-caps mb-2 text-primary">{m.name}</p>
            <p className="text-sm text-muted-foreground">{m.text}</p>
          </Card>
        ))}
      </div>

      <section className="mb-8">
        <SectionTitle eyebrow="Validação em janela móvel · Elo v1" title="Validação cronológica do ranking"/>
        <Card className="p-5">
          <p className="mb-4 text-xs leading-5 text-muted-foreground">
            Cada resultado é previsto antes de atualizar o Elo com ele. Somente partidas encerradas, sem odds e sem utilizar resultados futuros.
            Esta avaliação corresponde ao Elo de referência. Modelos aprendidos, quando aprovados na validação cronológica, aparecem separadamente nos testes retroativos registrados.
          </p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div><p className="text-xl font-bold tabular-nums">{elo.evaluation.count}</p><p className="text-xs text-muted-foreground">Partidas avaliadas</p></div>
            <div><p className="text-xl font-bold tabular-nums">{elo.evaluation.brier?.toFixed(4) ?? "—"}</p><p className="text-xs text-muted-foreground">Brier</p></div>
            <div><p className="text-xl font-bold tabular-nums">{elo.evaluation.logLoss?.toFixed(4) ?? "—"}</p><p className="text-xs text-muted-foreground">Log Loss</p></div>
            <div><p className="text-xl font-bold tabular-nums">{formatPct(elo.evaluation.accuracy)}</p><p className="text-xs text-muted-foreground">Acerto</p></div>
          </div>
          {elo.evaluation.count < 20 ? <p className="mt-4 text-xs text-warning">Histórico de teste ainda insuficiente para afirmar qualidade preditiva.</p> :
            <div className="mt-5 grid grid-cols-5 gap-2">
              {elo.evaluation.calibration.map((bin, i) => (
                <div key={i} className="rounded-lg bg-muted/20 p-2 text-center">
                  <p className="text-xs font-semibold">{i*20}–{(i+1)*20}%</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{bin.count ? formatPct(bin.observedRate,0) : "—"} observado</p>
                  <p className="text-[10px] text-muted-foreground">n={bin.count}</p>
                </div>
              ))}
            </div>}
          <p className="mt-4 text-[11px] text-muted-foreground">
            A amostra vai de {formatDateTime(elo.evaluation.from)} até {formatDateTime(elo.evaluation.to)}.
            O ranking é atualizado com novas partidas, mas esses testes não são previsões salvas antes do evento na tabela de previsões.
          </p>
        </Card>
      </section>

      <section className="mb-8">
        <SectionTitle title="Resultados do teste retroativo" />
        {backtests.length === 0 ? (
          <EmptyState title="Nenhum teste retroativo executado" description="Não há previsões comparadas com resultados reais ainda. Nenhuma taxa de acerto é exibida sem amostra." />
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
        {predictions.length === 0
          ? <EmptyState title="Nenhuma previsão pré-jogo registrada"
              description="O motor só salva previsões futuras com pelo menos 50 resultados históricos e 5 jogos por equipe. Resultados não são inventados." />
          : <Card tabIndex={0} role="region" aria-label="Tabela do histórico" className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Registrada em</TableHead>
                  <TableHead>Partida</TableHead>
                  <TableHead>Modelo</TableHead>
                  <TableHead className="text-right">Equipe 1</TableHead>
                  <TableHead className="text-right">Equipe 2</TableHead>
                  <TableHead className="text-right">Resultado</TableHead>
                  <TableHead className="text-right">Brier</TableHead>
                </TableRow></TableHeader>
                <TableBody>{predictions.map(p=>(
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDateTime(p.created_at)}</TableCell>
                    <TableCell><Link to="/partidas/$matchId" params={{matchId:p.match_id}}
                      className="inline-flex min-h-11 items-center text-xs font-semibold text-primary hover:underline sm:min-h-0">Ver confronto</Link></TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{p.model_version_id}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPct(p.team1_win_prob,1)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPct(p.team2_win_prob,1)}</TableCell>
                    <TableCell className="text-right text-xs">{p.resolved_at?"Conferido":"Aguardando"}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.brier!=null?Number(p.brier).toFixed(4):"—"}</TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </Card>}
        <p className="mt-2 text-xs text-muted-foreground">
          As probabilidades armazenadas não são alteradas depois do registro.
          Quando a fonte confirmar o resultado, a avaliação será acrescentada à previsão original.
        </p>
      </section>
    </AppShell>
  );
}
