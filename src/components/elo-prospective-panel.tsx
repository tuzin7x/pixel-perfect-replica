import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getEloProspectiveScoreboard } from "@/lib/elo-prospective.functions";
import { ELO_PROSPECTIVE_MIN_N } from "@/lib/engine/elo-prospective";

const pct = (v: number | null) => v === null ? "—" :
  (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const score = (v: number | null) => v === null ? "—" :
  v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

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
      </>;
    })()}
  </Card>;
}
