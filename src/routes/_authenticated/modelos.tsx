import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { getModelLab } from "@/lib/model-lab.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/modelos")({
  head: () => ({ meta: [{ title: "Laboratório de modelos | 7x Intelligence" }] }),
  component: ModelLabPage,
});

const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(1).replace(".", ",")}%`);
const n3 = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(3).replace(".", ","));

function ModelLabPage() {
  const fetch = useServerFn(getModelLab);
  const q = useQuery({ queryKey: ["model_lab_v1"], queryFn: () => fetch(), staleTime: 5 * 60_000 });
  const d = q.data;
  return (
    <AppShell>
      <PageHeader eyebrow="Transparência" title="Laboratório de modelos"
        description="Como o 7x é calibrado e quais modelos novos estão sendo provados com jogos reais antes de poderem decidir um palpite." />
      {q.isPending && <Card className="p-6 text-sm text-muted-foreground">Carregando…</Card>}
      {q.isError && <Card className="p-6 text-sm text-destructive">Não foi possível carregar o laboratório.</Card>}
      {d && (
        <div className="space-y-6">
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-extrabold">Calibração do 7x</h2>
            <p className="text-xs text-muted-foreground">
              Quando o 7x diz 65%, o time escolhido deveria ganhar perto de 65% das vezes. Cada barra compara a chance que o bot deu com o acerto real ({d.official.n} palpites com placar oficial).
            </p>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {d.official.bands.map((b) => (
                <div key={b.lo} className="rounded-md border p-2.5 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{Math.round(b.lo * 100)}–{Math.min(100, Math.round(b.hi * 100))}%</p>
                  {/* Below 30 picks a band is noise: neutral colour and an explicit note (designer review 2026-11-09). */}
                  <p className={cn("font-display text-xl font-extrabold", b.gap == null || b.n < 30 ? "text-muted-foreground" : b.gap >= -0.05 ? "text-success" : "text-warning")}>{pct(b.hit)}</p>
                  <p className="text-[10px] text-muted-foreground">{b.n} palpites · prometido {pct(b.meanP)}</p>
                  {b.n < 30 && <p className="text-[9px] font-semibold uppercase text-warning">amostra pequena</p>}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Média prometida {pct(d.official.meanP)} · acerto real {pct(d.official.hit)} · Brier {n3(d.official.brier)} (menor é melhor).</p>
          </Card>
          <Card className="overflow-x-auto p-5">
            <h2 className="mb-1 font-display text-lg font-extrabold">Modelos em teste</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              Cada modelo grava a previsão antes do jogo, sem odds, e é comparado com o modelo oficial nos mesmos jogos. Só depois de 150 jogos e com vantagem estatística ele pode virar oficial, por decisão do dono. Nenhum modelo em teste decide palpites.
            </p>
            <p className="mb-2 text-[10px] text-muted-foreground md:hidden">Deslize a tabela para o lado para ver todas as colunas →</p>
            <table className="w-full min-w-[44rem] text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border/60 text-left"><th className="py-2">Modelo</th><th className="text-right">Jogos</th><th className="text-right">Aguardando</th>
                  <th className="text-right">Acerto</th><th className="text-right">Log loss</th><th className="text-right">Brier</th><th className="pl-3">Situação</th></tr>
              </thead>
              <tbody className="tabular-nums">
                {d.models.map((m) => (
                  <tr key={m.version} className={cn("border-b border-border/30", m.champion && "bg-primary/5")}>
                    <td className="py-2"><span className="font-semibold">{m.label}</span><span className="ml-1 font-mono text-[10px] text-muted-foreground">{m.version}</span></td>
                    <td className="text-right">{m.settled}</td>
                    <td className="text-right">{m.pending}</td>
                    <td className="text-right font-semibold">{pct(m.accuracy)}</td>
                    <td className="text-right">{n3(m.logLoss)}</td>
                    <td className="text-right">{n3(m.brier)}</td>
                    <td className="pl-3 text-muted-foreground">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[10px] text-muted-foreground">Acerto e erros contam só jogos já liquidados pelo placar oficial; os modelos novos começaram a gravar em 06/11/2026.</p>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
