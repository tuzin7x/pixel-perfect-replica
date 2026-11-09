import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getPickPolicyBacktest } from "@/lib/pick-policy.functions";

const pct = (v: number | null | undefined) => v === null || v === undefined ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
const n = (v: number) => v.toLocaleString("pt-BR");
const BLOCK: Record<string, string> = {
  probability: "modelo abaixo de 58%", sample: "menos de 5 séries", recent: "pouca atividade recente",
  no_rank: "sem ranking Valve da época", rank_conflict: "ranking contradiz o palpite",
};

/** Historical backtest of the bot's full pick policy (model + evidence gates). */
export function PickPolicyCard() {
  const fetch = useServerFn(getPickPolicyBacktest);
  const q = useQuery({ queryKey: ["pick_policy_backtest_v1"], queryFn: () => fetch(), staleTime: 30 * 60_000, retry: 0 });
  const d = q.data;
  return (
    <Card className="mb-7 space-y-4 p-5">
      <div>
        <p className="text-sm font-semibold">Teste retroativo da política de palpites do 7x Bot</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Para cada partida já encerrada, o bot decide como se fosse antes do jogo: Elo com apenas jogos anteriores (embargo de 24h),
          mínimo de séries, ranking oficial da Valve da edição publicada <b>antes</b> do jogo e probabilidade de 58% ou mais.
          Depois confere o resultado oficial. Odds nunca entram.
        </p>
      </div>
      {q.isPending && <Skeleton className="h-28" />}
      {q.isError && <p className="text-sm text-destructive">Não foi possível calcular o backtest agora.</p>}
      {d && !d.ready && <p className="text-sm text-muted-foreground">{d.reason} Partidas no histórico: {n(d.history)}.</p>}
      {d?.ready && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-lg bg-surface-raised p-3">
              <p className="text-xs text-muted-foreground">Acerto dos palpites</p>
              <p className="font-display text-2xl font-extrabold text-success">{pct(d.summary.accuracy)}</p>
              <p className="text-[11px] text-muted-foreground">
                {d.summary.wilson95 ? `IC95 ${pct(d.summary.wilson95.lower)}–${pct(d.summary.wilson95.upper)}` : "—"}
              </p>
            </div>
            <div className="rounded-lg bg-surface-raised p-3">
              <p className="text-xs text-muted-foreground">Palpites</p>
              <p className="font-display text-2xl font-extrabold">{n(d.summary.picks)}</p>
              <p className="text-[11px] text-muted-foreground">de {n(d.summary.evaluated)} partidas ({pct(d.summary.coverage)})</p>
            </div>
            <div className="rounded-lg bg-surface-raised p-3">
              <p className="text-xs text-muted-foreground">Por semana</p>
              <p className="font-display text-2xl font-extrabold">{d.summary.perWeek?.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) ?? "—"}</p>
              <p className="text-[11px] text-muted-foreground">palpites em média</p>
            </div>
            <div className="rounded-lg bg-surface-raised p-3">
              <p className="text-xs text-muted-foreground">Só o modelo (≥58%, sem filtros)</p>
              <p className="font-display text-2xl font-extrabold">{pct(d.summary.modelOnly.accuracy)}</p>
              <p className="text-[11px] text-muted-foreground">{n(d.summary.modelOnly.picks)} jogos</p>
            </div>
          </div>
          <div className="grid gap-3 text-xs md:grid-cols-2">
            <div className="space-y-1">
              <p className="font-semibold">Por formato</p>
              {(["BO1", "BO3", "BO5"] as const).map((f) => (
                <p key={f} className="flex justify-between text-muted-foreground">
                  <span>{f}</span><span className="tabular-nums">{pct(d.summary.byFormat[f].accuracy)} · {n(d.summary.byFormat[f].picks)} palpites</span>
                </p>
              ))}
            </div>
            <div className="space-y-1">
              <p className="font-semibold">Por que o bot se absteve</p>
              {Object.entries(d.summary.blocked).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <p key={k} className="flex justify-between text-muted-foreground"><span>{BLOCK[k] ?? k}</span><span className="tabular-nums">{n(v)}</span></p>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {n(d.history)} partidas no histórico · {d.editions} edições oficiais do ranking Valve ·
            período {d.summary.from?.slice(0, 10)} a {d.summary.to?.slice(0, 10)}. Retrospectivo: confirma a regra no passado, não garante o futuro.
          </p>
        </>
      )}
    </Card>
  );
}
