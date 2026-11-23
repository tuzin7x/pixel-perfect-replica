import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck } from "lucide-react";
import { getFixPaper, getFixValidation } from "@/lib/integrity-monitor.functions";
import { FIX_LEVEL_LABEL } from "@/lib/engine/fix-score";

const pct = (x: number | null) => (x === null ? "—" : Math.round(x * 100) + "%");

/** Does the fix index work? Peak level of each finished match against the official result (owner 2026-11-23). */
const money = (x: number) => (x < 0 ? "−" : "+") + "US$ " + Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "Se você tivesse seguido o índice": simulated US$ 10 on the money side at the first "Suspeita alta" (owner 2026-11-23). */
function FixPaperSection() {
  const read = useServerFn(getFixPaper);
  const q = useQuery({ queryKey: ["integrity", "fix-paper"], queryFn: () => read(), staleTime: 60_000, meta: { persist: false } });
  const d = q.data;
  if (!d) return null;
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <h3 className="font-bold">Se você tivesse seguido o índice</h3>
      <p className="text-xs text-muted-foreground">Simulação: US$ 10 no lado do dinheiro quando a partida chega a Suspeita alta, no último preço + 1¢ e com a taxa da Polymarket. Nenhuma ordem real.</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Entradas", `${d.entries} (${d.settled} encerradas)`],
          ["Acertos", d.hitRate === null ? "—" : `${pct(d.hitRate)} (preço pedia ${pct(d.avgPrice)})`],
          ["Resultado", money(d.profit)],
          ["Retorno", d.roi === null ? "—" : `${d.roi >= 0 ? "+" : ""}${Math.round(d.roi * 100)}%`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border/60 bg-background/40 px-2.5 py-2"><p className="text-[10px] uppercase text-muted-foreground">{k}</p><p className="text-sm font-black">{v}</p></div>
        ))}
      </div>
      {d.list.length > 0 && (
        <ul className="mt-2 divide-y divide-border/40 text-xs">
          {d.list.slice(0, 8).map((x: any) => (
            <li key={x.matchId} className="flex flex-wrap items-center gap-x-2 py-1">
              <span className="font-semibold">{x.match ?? "partida"}</span><span className="text-muted-foreground">→ {x.team} a {Math.round(x.price * 100)}¢</span>
              <span className={"ml-auto font-mono font-bold " + (x.result === "won" ? "text-emerald-300" : x.result === "lost" ? "text-red-300" : "text-muted-foreground")}>
                {x.result === "won" ? `ganhou ${money(x.profit)}` : x.result === "lost" ? `perdeu ${money(x.profit)}` : x.result === "void" ? "anulada" : "aguardando"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">{d.settled < 30 ? "Poucas entradas encerradas ainda: o resultado só diz algo depois de dezenas." : "Compare o % de acertos com o que o preço pedia: acima disso é vantagem real."}</p>
    </div>
  );
}

export function FixValidationPanel() {
  const read = useServerFn(getFixValidation);
  const q = useQuery({ queryKey: ["integrity", "fix-validation"], queryFn: () => read(), staleTime: 10 * 60_000, meta: { persist: false } });
  const d = q.data;
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4" aria-label="Validação do índice de fix">
      <h2 className="flex items-center gap-2 text-lg font-black"><ShieldCheck className="size-5 text-primary" aria-hidden="true" />O índice de fix acerta?</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Para cada partida encerrada, o nível mais alto que o índice chegou contra o resultado oficial. Se o índice funciona, nos níveis altos o
        <b className="text-foreground"> lado do dinheiro</b> vence mais e o <b className="text-foreground">azarão</b> vence mais do que o preço de abertura previa.
      </p>
      {q.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Carregando…</p> : q.isError || !d ? <p className="mt-3 text-sm text-red-300">Validação indisponível agora.</p> : (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <thead className="text-left text-[11px] uppercase text-muted-foreground">
                <tr><th className="py-1">Nível máximo</th><th>Partidas</th><th>Lado do dinheiro venceu</th><th>Azarão venceu</th><th>Azarão esperado (preço)</th></tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {d.rows.map((r) => (
                  <tr key={r.level}>
                    <td className="py-1.5 font-semibold">{FIX_LEVEL_LABEL[r.level]}</td>
                    <td className="font-mono">{r.matches}</td>
                    <td className="font-mono">{pct(r.moneySideWon)}</td>
                    <td className={"font-mono " + (r.underdogWon !== null && r.underdogExpected !== null && r.underdogWon > r.underdogExpected + 0.1 ? "font-black text-red-300" : "")}>{pct(r.underdogWon)}</td>
                    <td className="font-mono text-muted-foreground">{pct(r.underdogExpected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {d.total} partida(s) encerrada(s) com histórico ({d.recorded} acompanhadas, versão {d.version}).
            {d.total < 30 ? " Amostra ainda pequena: o histórico começou agora e a leitura só fica confiável com dezenas de partidas por nível." : ""}
          </p>
        </>
      )}
      <FixPaperSection />
    </section>
  );
}
