import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { getModelLab, type LabModel } from "@/lib/research/model-lab.functions";
import { MarketRealityBanner } from "@/components/market-reality-banner";
import { QueryErrorNotice } from "@/components/query-error";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/modelos")({
  head: () => ({ meta: [{ title: "Laboratório de modelos | 7x Intelligence" },
      { "name": "description", "content": "Comparação de modelos e evidências de avaliação do 7x Intelligence." },
      { "property": "og:title", "content": "Laboratório de modelos | 7x Intelligence" },
      { "property": "og:description", "content": "Comparação de modelos e evidências de avaliação do 7x Intelligence." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ] }),
  component: ModelLabPage,
});

const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(1).replace(".", ",")}%`);
const n3 = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(3).replace(".", ","));
const sg = (x: number) => (x > 0 ? "+" : "") + n3(x);
type Iv = { n: number; mean: number; lower: number; upper: number } | null;
/** "−0,012 (−0,030 a +0,004) · n=88"; negative = the model errs less than the reference. */
function Delta({ d, empty = "—" }: { d: Iv; empty?: string }) {
  if (!d) return <span className="text-muted-foreground">{empty}</span>;
  const tone = d.upper < 0 ? "text-success" : d.lower > 0 ? "text-destructive" : "text-foreground";
  return <span className={tone}>{sg(d.mean)} <span className="text-muted-foreground">({sg(d.lower)} a {sg(d.upper)}) · n={d.n}</span></span>;
}
function Hit({ s }: { s: LabModel["model"] }) {
  return <>{pct(s.accuracy)}{s.wilson95 && <span className="block text-[10px] font-normal text-muted-foreground">IC95 {pct(s.wilson95.lo)}–{pct(s.wilson95.hi)}</span>}</>;
}

function ModelLabPage() {
  const fetch = useServerFn(getModelLab);
  const q = useQuery({ queryKey: ["model_lab_v3"], queryFn: () => fetch(), staleTime: 5 * 60_000 });
  const d = q.data;
  return (
    <AppShell>
      <PageHeader eyebrow="Transparência" title="Laboratório de modelos"
        description="Como o 7x é calibrado e quais modelos novos estão sendo provados com jogos reais antes de poderem decidir um palpite." />
      {/* The yardstick is the market close (designer + quant review 2026-11-09). */}
      <MarketRealityBanner className="mb-6" />
      {q.isPending && <Card className="p-6 text-sm text-muted-foreground">Carregando…</Card>}
      {q.isError && <QueryErrorNotice what="o laboratório" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />}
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
          <Card tabIndex={0} role="region" aria-label="Tabela de calibração" className="overflow-x-auto p-5">
            <h2 className="mb-1 font-display text-lg font-extrabold">Modelos em teste</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              Cada modelo grava a previsão antes do jogo, sem odds (exceto a linha "Mercado (referência, β = 0)", que é o próprio preço da Polymarket na hora da gravação e nunca vira palpite), e só é medido nos jogos em que ele E o Elo oficial foram liquidados (comparação pareada). Δ log loss = erro do modelo − erro da referência: negativo é melhor. A régua final é o preço de fechamento do mercado (último tick negociável da Polymarket antes do início real, sem margem{d.closeSources ? `: ${d.closeSources.tick} jogos com tick${d.closeSources.snapshot_t30 ? `, ${d.closeSources.snapshot_t30} só com o snapshot T-30 de reserva` : ""}` : ""}). Só depois de 150 jogos pareados e com vantagem estatística corrigida por Bonferroni ({d.challengers} modelos testados ao mesmo tempo) um modelo pode virar oficial, por decisão do dono. Nenhum modelo em teste decide palpites.
            </p>
            <p className="mb-2 text-[10px] text-muted-foreground md:hidden">Deslize a tabela para o lado para ver todas as colunas →</p>
            <table className="w-full min-w-[60rem] text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border/60 text-left"><th className="py-2">Modelo</th><th className="pl-3">Situação</th>
                  <th className="text-right">Jogos pareados</th><th className="text-right">Aguardando</th>
                  <th className="text-right">Acerto (IC95)</th><th className="text-right">Elo nos mesmos jogos</th>
                  <th className="text-right">Log loss modelo · Elo</th><th className="pl-3 text-right">Δ log loss vs Elo oficial (IC95)</th>
                  <th className="pl-3 text-right">Δ log loss vs fechamento do mercado (IC95, n pareado)</th></tr>
              </thead>
              <tbody className="tabular-nums">
                {d.models.map((m) => (
                  <tr key={m.version} className={cn("h-11 border-b border-border/30", m.champion && "bg-primary/5")}>
                    <td className="py-2"><span className="font-semibold">{m.label}</span><span className="ml-1 hidden font-mono text-[10px] text-muted-foreground md:inline">{m.version}</span></td>
                    <td className="pl-3 text-muted-foreground">{m.status}</td>
                    <td className="text-right">{m.paired}</td>
                    <td className="text-right">{m.pending}</td>
                    <td className="text-right font-semibold"><Hit s={m.model} /></td>
                    <td className="text-right">{m.champion ? "—" : <Hit s={m.elo} />}</td>
                    <td className="text-right">{n3(m.model.logLoss)}{!m.champion && <> · {n3(m.elo.logLoss)}</>}</td>
                    <td className="pl-3 text-right">{m.champion ? "referência" : <Delta d={m.deltaVsElo} empty="sem pares" />}</td>
                    <td className="pl-3 text-right">
                      <Delta d={m.deltaVsMarket} empty="sem fechamento" />
                      {!m.champion && m.eloVsMarket && <span className="block text-[10px] text-muted-foreground">Elo nos mesmos jogos: {sg(m.eloVsMarket.mean)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[10px] text-muted-foreground">Contam só jogos já liquidados pelo placar oficial; os modelos novos começaram a gravar em 06/11/2026. IC95 por bootstrap pareado (por dia quando há 10 dias ou mais; semente fixa); a situação usa o intervalo corrigido de Bonferroni (nível {(100 - 5 / Math.max(1, d.challengers)).toFixed(2).replace(".", ",")}%). Amostra pequena = inconclusivo.</p>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
