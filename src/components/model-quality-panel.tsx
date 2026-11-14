import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Gauge, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getModelQuality, type CalibGroup, type FinCohortView } from "@/lib/model-quality.functions";
import type { FinMetrics } from "@/lib/engine/financial-metrics";
import { cn } from "@/lib/utils";

const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(1).replace(".", ",")}%`);
const spct = (x: number | null | undefined) => (x == null ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1).replace(".", ",")}%`);
const ci = (lo: number | null, hi: number | null) => (lo == null || hi == null ? "" : ` [${spct(lo)}; ${spct(hi)}]`);
const VERDICT: Record<FinMetrics["verdict"], string> = {
  amostra_insuficiente: "amostra insuficiente (a leitura exige 150 entradas com fechamento)", positivo: "positivo", negativo: "negativo", inconclusivo: "inconclusivo",
};
function finLine(m: FinMetrics) {
  return `${m.settled} decididas · WinRate ${pct(m.winRate)}${ci(m.winLo, m.winHi)} · ROI líquido ${spct(m.roi)}${ci(m.roiLo, m.roiHi)} (${m.units >= 0 ? "+" : ""}${m.units.toFixed(2).replace(".", ",")} u) · CLV líquido ${spct(m.clvMean)}${ci(m.clvLo, m.clvHi)} em ${m.clvN} · odd média ${m.meanOdd == null ? "—" : m.meanOdd.toFixed(2).replace(".", ",")} · taxa ${pct(m.meanFeeShare)} da stake · drawdown ${m.maxDrawdown.toFixed(2).replace(".", ",")} u · ${m.longestLosingStreak} derrotas seguidas`;
}
/** fin-v1 prospective cohort (admin): entries vs every priced pick of the SAME cohort, net of the fee, R47 close. */
function FinCohort({ f }: { f: FinCohortView }) {
  return (
    <div data-fin-cohort="">
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Estratégia financeira fin-v1 (simulação, stake fixa de 1 unidade)</h3>
      <p className="text-xs"><b>Entradas:</b> {f.primary.entries} de {f.picks} palpites ({pct(f.primary.coverage)}) · {finLine(f.primary)} · <b>{VERDICT[f.primary.verdict]}</b></p>
      <p className="mt-1 text-xs text-muted-foreground"><b>Mesma coorte, todos os palpites com odd:</b> {finLine(f.allPicks)}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">
        Grade pré-registrada (leitura com correção de Bonferroni, nunca exibida como entrada): {f.grid.map((g) => `${g.id} ${g.metrics.settled} · ${spct(g.metrics.roi)} · ${VERDICT[g.metrics.verdict].split(" (")[0]}`).join(" | ")}.
        Preço do momento do registro; fechamento oficial (regra R47); valores líquidos da taxa da Polymarket. Simulação: nenhuma ordem, nenhuma carteira.
      </p>
    </div>
  );
}
const ALERT: Record<string, { label: string; cls: string }> = {
  ok: { label: "calibrado", cls: "text-success" },
  overconfident: { label: "confiante demais", cls: "text-destructive" },
  underconfident: { label: "cauteloso demais", cls: "text-warning" },
  degrading: { label: "piorando (últimos 30)", cls: "text-destructive" },
  insufficient: { label: "amostra pequena", cls: "text-muted-foreground" },
};

function CalibTable({ title, groups }: { title: string; groups: CalibGroup[] }) {
  if (!groups.length) return null;
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">{title}</h3>
      <table className="w-full min-w-[60rem] text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border/60 text-left">
            <th className="py-1.5">Grupo</th><th className="pl-2">Situação</th><th className="text-right">n</th><th className="text-right">Prob. média</th><th className="text-right">Acerto real</th>
            <th className="text-right">IC95 do acerto</th><th className="text-right">Brier</th><th className="text-right">ECE</th><th className="pl-3">50–55 · 55–60 · 60–65 · 65–70 · 70–80 · 80+</th>
            <th className="pl-3">Estudo histórico (retrospectivo)</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {groups.map((g) => {
            const r = g.report, a = ALERT[r.alert] ?? ALERT.ok!;
            return (
              <tr key={g.key} className="border-b border-border/30">
                <td className="py-1.5"><span className="font-semibold">{g.label}</span>
                  {g.versions ? <span className="ml-1 text-[10px] text-muted-foreground">({g.versions} versões)</span> : null}
                  {g.note ? <p className="text-[10px] font-normal text-muted-foreground">{g.note}</p> : null}</td>
                {/* Verdict right after the group, so it stays on screen on phones (designer review). */}
                <td className={cn("pl-2 font-semibold", a.cls)}>{r.alert === "insufficient" ? `${a.label}: faltam ${r.missing} jogos` : a.label}</td>
                <td className="text-right">{r.n}</td>
                <td className="text-right">{pct(r.meanP)}</td>
                <td className="text-right font-semibold">{pct(r.hit)}</td>
                <td className="text-right text-muted-foreground">{r.hitCi ? `${pct(r.hitCi.lo)}–${pct(r.hitCi.hi)}` : "—"}</td>
                <td className="text-right">{r.brier == null ? "—" : r.brier.toFixed(3)}</td>
                <td className="text-right">{r.ece == null ? "—" : pct(r.ece)}</td>
                <td className="pl-3 font-mono text-[10px] text-muted-foreground">
                  {r.bands.map((b) => (b.n ? `${pct(b.hit)}(${b.n})` : "—")).join(" · ")}
                </td>
                <td className="pl-3 text-[11px]" title={g.retro?.source}>
                  {g.retro ? <span>{pct(g.retro.accuracy)} de acerto em <b>{g.retro.n.toLocaleString("pt-BR")}</b> jogos{g.retro.logLoss != null ? ` · log loss ${g.retro.logLoss.toFixed(3)}` : ""}</span> : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Admin-only: calibration of every recorded pick/model + data-quality watchdog. */
export function ModelQualityPanel() {
  const fetch = useServerFn(getModelQuality);
  const q = useQuery({ queryKey: ["model_quality_v1"], queryFn: () => fetch(), staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const d = q.data;
  return (
    <Card className="mb-8 overflow-hidden p-0">
      <div className="flex items-center gap-2 border-b border-border/60 px-5 py-4">
        <Gauge className="size-5 text-primary" aria-hidden="true" />
        <h2 className="font-display text-lg font-extrabold">Calibração e qualidade dos dados</h2>
        <span className="ml-auto text-[11px] text-muted-foreground">{d ? "atualiza a cada 5 min" : "carregando…"}</span>
      </div>
      {q.isError && <p className="p-5 text-sm text-destructive">{(q.error as Error).message}</p>}
      {d && (
        <div className="space-y-6 p-5">
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <ShieldAlert className="size-3.5" aria-hidden="true" /> Vigia de dados
            </h3>
            {d.issues.length === 0 ? (
              <p className="text-sm text-success">Nenhum problema encontrado.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {d.issues.map((i, k) => (
                  <li key={k} className="flex flex-wrap gap-2">
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase", i.severity === "alta" ? "bg-destructive/15 text-destructive" : i.severity === "media" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground")}>{i.severity}</span>
                    <span>{i.message}</span>
                    {i.ids.length > 0 && <span className="font-mono text-[10px] text-muted-foreground">{i.ids.slice(0, 4).join(", ")}{i.ids.length > 4 ? "…" : ""}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Quando o modelo diz 65%, o lado escolhido deveria ganhar perto de 65% das vezes. Faixas: acerto real (n). Alertas só disparam quando a diferença passa de 2 erros-padrão. "IC95 do acerto" mostra a margem real: com poucos jogos ela é larga, e é por isso que ainda não dá para concluir. O "Estudo histórico" vem de testes retrospectivos com milhares de jogos (dados que o modelo não viu); não é resultado ao vivo e não se mistura com ele.
          </p>
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Movimento da linha (meio → meio do livro, do registro até o último preço antes do jogo) · últimos 14 dias</h3>
            <div className="flex flex-wrap gap-2">
              {d.clv.map((g) => (
                <div key={g.key} className="rounded-md border px-3 py-2 text-xs">
                  <p className="text-muted-foreground">{g.label}</p>
                  <p className={cn("text-lg font-bold tabular-nums", g.avg == null ? "" : g.avg >= 0 ? "text-success" : "text-destructive")}>
                    {g.avg == null ? "—" : `${g.avg >= 0 ? "+" : ""}${(g.avg * 100).toFixed(1).replace(".", ",")}%`}
                  </p>
                  <p className="text-[10px] text-muted-foreground">{g.n} palpites · {g.beatShare == null ? "—" : Math.round(g.beatShare * 100) + "%"} com a linha a favor</p>
                </div>
              ))}
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">Preço justo (meio do livro, só com spread ≤ 10 centavos) do lado escolhido no registro vs último preço justo antes do jogo (Polymarket). Livros vazios são ignorados. Positivo = o mercado andou na direção do palpite. Isto é movimento de linha, não CLV: o CLV líquido contra o fechamento oficial (regra R47) fica no bloco do WinRate (só admin). Só avaliação, nunca entra no modelo.</p>
          </div>
          {d.financial && <FinCohort f={d.financial} />}
          {d.paperCoverage && (
            <div>
              <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Cobertura do livro de papel (palpites oficiais desde 09/11)</h3>
              <p className="text-xs">
                <b className="tabular-nums">{d.paperCoverage.covered}/{d.paperCoverage.n}</b> com entrada
                {d.paperCoverage.share != null && <> ({Math.round(d.paperCoverage.share * 100)}%)</>}. Sem entrada: {d.paperCoverage.missing.noMarket} sem mercado na Polymarket ·{" "}
                {d.paperCoverage.missing.postponedOrCancelled} adiados ou cancelados · {d.paperCoverage.missing.noExecutablePrice} com mercado mas sem preço executável (spread &gt; 0,10 ou livro velho) enquanto o palpite estava aberto.
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">O CLV só mede mercados líquidos: estes números dizem quanto do bot fica fora da medição.</p>
            </div>
          )}
          <CalibTable title="Palpites oficiais por tipo" groups={d.official} />
          <CalibTable title="Palpites oficiais por formato" groups={d.byFormat} />
          <CalibTable title="Modelos em teste (sombra)" groups={d.shadow} />
        </div>
      )}
    </Card>
  );
}
