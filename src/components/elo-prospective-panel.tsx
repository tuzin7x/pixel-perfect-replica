import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getEloProspectiveScoreboard } from "@/lib/elo-prospective.functions";
import { ELO_PROSPECTIVE_MIN_N, type EloSegmentStats } from "@/lib/engine/elo-prospective";

const pct = (v: number | null) => v === null ? "—" :
  (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const score = (v: number | null) => v === null ? "—" :
  v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

function ErrorBreakdown({ title, values }: {
  title: string; values: [string, EloSegmentStats][];
}) {
  return <div className="min-w-0 space-y-1.5">
    <h4 className="text-xs font-semibold">{title}</h4>
    <div tabIndex={0} role="region" aria-label="Tabela do Elo prospectivo" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring rounded-lg border border-border/60">
      <table className="w-full min-w-[290px] text-[11px]">
        <thead className="text-muted-foreground">
          <tr className="border-b border-border/60">
            <th className="px-2 py-1.5 text-left font-medium">Faixa</th>
            <th className="px-2 text-right font-medium">Jogos</th>
            <th className="px-2 text-right font-medium">Acerto</th>
            <th className="px-2 text-right font-medium">Brier</th>
          </tr>
        </thead>
        <tbody>
          {values.map(([name, v]) => <tr key={name} className="border-b border-border/40 last:border-b-0">
            <td className="px-2 py-1.5">{name}</td>
            <td className="px-2 text-right font-mono tabular-nums">{v.n || "—"}</td>
            <td className="px-2 text-right font-mono tabular-nums">{pct(v.accuracy)}</td>
            <td className="px-2 text-right font-mono tabular-nums">{score(v.brier)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}

/** Admin-only. Officially settled Elo forecasts, never retrospectively manufactured. */
export function EloProspectivePanel() {
  const fetchBoard = useServerFn(getEloProspectiveScoreboard);
  const query = useQuery({
    queryKey: ["elo_prospective_scoreboard_v1"],
    queryFn: () => fetchBoard(),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 0,
  });
  const result = query.data;
  if (result?.access === "restricted") return null;
  return <Card className="space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-bold">
        <Activity className="size-4 text-primary"/> Elo · validação prospectiva
      </h2>
      <Badge variant="outline">Resultados oficiais, sem odds</Badge>
    </div>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Avalia apenas previsões Elo congeladas antes do início e liquidadas oficialmente.
      Não usa retrospectivamente jogos vencedores para escolher um limite. O percentual sozinho
      não basta: a calibração (Brier) e o intervalo estatístico também precisam passar.
    </p>
    {query.isPending && <div className="h-16 animate-pulse rounded-lg border bg-muted/30"/>}
    {query.isError && <p className="text-xs text-destructive">
      Não foi possível verificar a validação do Elo. Nenhum número foi estimado.
    </p>}
    {result?.access === "admin" && (() => {
      const m = result.metrics;
      const remaining = Math.max(0, ELO_PROSPECTIVE_MIN_N - m.n);
      return <>
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-lg border border-border/70 p-2">
            <p className="text-muted-foreground">Liquidadas válidas</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums">{m.n} / {ELO_PROSPECTIVE_MIN_N}</p>
          </div>
          <div className="rounded-lg border border-border/70 p-2">
            <p className="text-muted-foreground">Brier</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums">{score(m.brier)}</p>
          </div>
          <div className="rounded-lg border border-border/70 p-2">
            <p className="text-muted-foreground">Acerto, sem empates de modelo</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums">{pct(m.accuracy)}</p>
          </div>
          <div className="rounded-lg border border-border/70 p-2">
            <p className="text-muted-foreground">IC95 de acerto</p>
            <p className="mt-1 font-mono text-sm font-bold tabular-nums">
              {m.wilson95 ? pct(m.wilson95.lower) + " a " + pct(m.wilson95.upper) : "—"}
            </p>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {m.pending} aguardando liquidação · {m.decided} decisões efetivas · {m.excluded} sem integridade verificável ·
          {" "}{m.duplicated} duplicadas excluídas.
          {remaining > 0 && <> Faltam pelo menos <b>{remaining}</b> resultados válidos.</>}
        </p>
        <div className="flex items-center gap-2 text-xs">
          {m.eligible && !result.truncated
            ? <ShieldCheck className="size-4 text-success" aria-label="Validação atingida"/>
            : <Activity className="size-4 text-warning" aria-label="Validação pendente"/>}
          <span className={m.eligible && !result.truncated ? "text-success" : "text-muted-foreground"}>{m.reason}</span>
        </div>
        <p className="text-[11px] leading-5 text-muted-foreground">
          Aprovação exige 200 previsões oficiais, pelo menos 160 decisões efetivas (mínimo de 80% da amostra), Brier até 0,2400 e limite inferior de Wilson acima de 50%.
          Mesmo se passar, cada partida ainda precisa de evidência própria; isso não promete 62% de acerto.
        </p>
        <details className="rounded-lg border border-border/70 bg-card/40">
          <summary className="min-h-11 sm:min-h-0 cursor-pointer p-3 text-xs font-semibold">
            Investigar erros: formato, probabilidade, Elo e forma recente
          </summary>
          <div className="space-y-3 border-t border-border/60 p-3">
            <p className="text-[11px] leading-5 text-muted-foreground">
              Análise descritiva dos mesmos jogos válidos da avaliação prospectiva.
              Não decide o vencedor nem ajusta probabilidades ou limites de aprovação.
              Faixas com menos de 30 jogos são exploratórias, sem conclusão estatística.
              Formatos e fases antigos usam a classificação oficial atual apenas
              para descrição; nas novas previsões ambos serão congelados no registro.
            </p>
            <div className="grid gap-4 lg:grid-cols-2">
              <ErrorBreakdown title="Formato da série"
                values={Object.entries(m.diagnostics.byFormat)}/>
              <ErrorBreakdown title="Probabilidade do lado favorito segundo Elo"
                values={Object.entries(m.diagnostics.byConfidence)}/>
              <ErrorBreakdown title="Diferença de rating Elo antes do jogo"
                values={Object.entries(m.diagnostics.byRatingGap)}/>
              <ErrorBreakdown title="Diferença de vitórias nas últimas cinco séries"
                values={Object.entries(m.diagnostics.byRecentForm)}/>
              <ErrorBreakdown title="Fase do campeonato"
                values={Object.entries(m.diagnostics.byStage)}/>
              <ErrorBreakdown title="Trajetória anterior na mesma competição"
                values={Object.entries(m.diagnostics.byStageTrajectory)}/>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Forma recente é apenas contexto congelado, com embargo de 24 h.
              Para comparar taxas, ambas as equipes precisam de três séries válidas;
              jogos antigos sem esse snapshot aparecem como “Sem forma congelada”.
              A trajetória entre grupos e playoffs requer pelo menos 3 jogos de cada fase
              para uma equipe, registrados antes da previsão. Uma melhora histórica
              não comprova vantagem contra adversários de força diferente.
              Sem odds de mercado e sem retroagir previsões.
            </p>
          </div>
        </details>
      </>;
    })()}
  </Card>;
}
