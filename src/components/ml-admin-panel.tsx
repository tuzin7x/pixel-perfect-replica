import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit } from "lucide-react";
import { getMlOverview } from "@/lib/ml-admin.functions";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const f = (v: unknown, d = 3) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(d) : "—");
const pc = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? (v * 100).toFixed(1).replace(".", ",") + "%" : "—");
const STATUS: Record<string, string> = { champion: "Campeão", challenger: "Desafiante", retired: "Aposentado", rejected: "Rejeitado" };

/** ML platform: model registry, retrospective test (never promotes) and prospective comparison (promotes). */
export function MlAdminPanel() {
  const fetch = useServerFn(getMlOverview);
  const q = useQuery({ queryKey: ["ml_overview_v1"], queryFn: () => fetch(), staleTime: 60_000 });
  const d = q.data;
  return (
    <section className="mt-6 rounded-xl border border-border/70 bg-card/85 p-5" aria-label="Machine Learning">
      <div className="flex items-center gap-2">
        <BrainCircuit className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-sm font-semibold">Machine Learning · campeão × desafiantes</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Treino diário e previsões de hora em hora no GitHub Actions. O teste retrospectivo só registra desafiantes; a promoção exige previsões
        gravadas antes do jogo (n ≥ 150) com log loss significativamente menor que o Elo registrado. Os palpites do bot continuam no Elo até essa prova.
      </p>
      {q.isPending && <p className="mt-3 text-sm text-muted-foreground">Carregando…</p>}
      {q.isError && <p className="mt-3 text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Falha"}</p>}
      {d && !d.available && <p className="mt-3 text-sm text-muted-foreground">Plataforma de ML ainda não ativa neste servidor.</p>}
      {d?.available && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-xs">
              <thead><tr className="text-left text-muted-foreground">
                <th className="py-1.5">Versão</th><th>Status</th><th>Teste: log loss</th><th>Acerto</th><th>ECE</th><th>≥70%</th><th>Δ vs Elo (IC95)</th><th>Prospectivo</th>
              </tr></thead>
              <tbody className="divide-y divide-border/50">
                {d.versions.length === 0 && <tr><td colSpan={8} className="py-3 text-muted-foreground">Nenhum modelo treinado ainda.</td></tr>}
                {d.versions.map((v: any) => {
                  const t = v.metrics?.test ?? {}, vs = v.metrics?.vsEloTest ?? {}, pr = d.evaluation?.summary?.[v.version];
                  return (
                    <tr key={v.version}>
                      <td className="py-2 font-mono">{v.version}</td>
                      <td><span className={cn("rounded px-1.5 py-0.5 font-semibold", v.status === "champion" ? "bg-success/15 text-success" : v.status === "challenger" ? "bg-cyan-500/15 text-cyan-300" : "bg-muted text-muted-foreground")}
                        title={v.status_reason ?? undefined}>{STATUS[v.status] ?? v.status}</span></td>
                      <td className="tabular-nums">{f(t.logloss, 4)}</td>
                      <td className="tabular-nums">{pc(t.accuracy)}</td>
                      <td className="tabular-nums">{f(t.ece, 3)}</td>
                      <td className="tabular-nums">{t.selective?.["0.7"]?.n ?? "—"} · {pc(t.selective?.["0.7"]?.acc)}</td>
                      <td className="tabular-nums">{f(vs.mean, 4)} ({f(vs.lo95, 4)}..{f(vs.hi95, 4)})</td>
                      <td className="tabular-nums">{pr?.n ? `n=${pr.n} · Δ ${f(pr.vsReference?.mean, 4)}` : "aguardando jogos"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {typeof (d.evaluation?.familySummary as any)?._skipped === "string" && (
            <p className="mt-4 text-[11px] text-warning">Avaliação por família não contou nada: {(d.evaluation!.familySummary as any)._skipped}.</p>
          )}
          {d.evaluation?.familySummary && typeof (d.evaluation.familySummary as any)._skipped !== "string" && Object.keys(d.evaluation.familySummary).length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <h3 className="text-xs font-semibold">Por família (previsão gravada antes do jogo) · contra o Elo e contra o mercado</h3>
              <p className="text-[10px] text-muted-foreground">Δ log loss (negativo = melhor) com IC95 pareado. "Mercado" = fechamento sem margem da Polymarket (último tick negociável antes do início real; sem tick, o snapshot T-30 de reserva): só avaliação, o modelo nunca vê odds. Só previsões da revisão atual do pipeline contam; só a família promove.</p>
              <table className="mt-1 w-full min-w-[560px] text-xs">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1.5">Família</th><th>n</th><th>vs Elo</th><th>n mercado</th><th>vs mercado</th></tr></thead>
                <tbody className="divide-y divide-border/50">
                  {Object.entries(d.evaluation.familySummary as Record<string, any>).map(([fam, s]) => (
                    <tr key={fam}>
                      <td className="py-1.5 font-mono">{fam}</td>
                      <td className="tabular-nums">{s?.n ?? 0}</td>
                      <td className="tabular-nums">{s?.vsReference?.mean == null ? "—" : `${f(s.vsReference.mean, 4)} (${f(s.vsReference.lo95, 4)}..${f(s.vsReference.hi95, 4)})`}</td>
                      <td className="tabular-nums">{s?.vsMarket?.n ?? "—"}</td>
                      <td className={cn("tabular-nums", s?.vsMarket?.lo95 > 0 ? "text-destructive" : s?.vsMarket?.hi95 < 0 ? "text-success" : "")}>
                        {s?.vsMarket?.mean == null ? "aguardando" : `${f(s.vsMarket.mean, 4)} (${f(s.vsMarket.lo95, 4)}..${f(s.vsMarket.hi95, 4)})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3 className="mt-4 text-xs font-semibold">Execuções recentes</h3>
          <ul className="mt-1 space-y-1 text-[11px]">
            {d.runs.length === 0 && <li className="text-muted-foreground">Nenhuma execução registrada.</li>}
            {d.runs.map((r: any, i: number) => (
              <li key={i} className="flex flex-wrap gap-x-2">
                <span className="tabular-nums text-muted-foreground">{formatDateTime(r.started_at)}</span>
                <b>{r.kind}</b>
                <span className={r.status === "success" ? "text-success" : r.status === "error" ? "text-destructive" : "text-warning"}>{r.status}</span>
                {r.registered && <span>registradas: {(r.registered as string[]).join(", ") || "nenhuma"}</span>}
                {typeof r.recorded === "number" && <span>previsões gravadas: {r.recorded}{r.rejected ? ` (recusadas ${r.rejected})` : ""}</span>}
                {r.applied && (r.applied as string[]).length > 0 && <span>decisões: {(r.applied as string[]).join(", ")}</span>}
                {r.error_message && <span className="text-destructive">{r.error_message}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
