import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Scale } from "lucide-react";
import { getMonitorValidation } from "@/lib/integrity-monitor.functions";
import { friendlyCard, friendlySubcard } from "./terminal-friendly";

const pct = (x: number | null) => (x == null ? "—" : Math.round(x * 100) + "%");

/** Seção 13 Performance & Validation: shows bad results too; nothing is hidden or cherry-picked. */
export function MonitorValidation() {
  const read = useServerFn(getMonitorValidation);
  const q = useQuery({ queryKey: ["integrity", "validation"], queryFn: () => read(), staleTime: 5 * 60_000, meta: { persist: false } });
  const d = q.data;
  return (
    <section className={friendlyCard} aria-label="Validação do monitor">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Scale className="size-5" aria-hidden="true" /> O monitor funciona?</h2>
      {q.isLoading && <p className="mt-2 text-sm text-muted-foreground">Calculando…</p>}
      {q.isError && <p className="mt-2 text-sm text-muted-foreground">Indisponível agora.</p>}
      {d && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">{d.checkedMatches} partida(s) verificada(s) pelo {d.version}, {d.finished} já encerrada(s) com resultado oficial. Para cada uma vale a verificação de maior índice e o lado para onde o dinheiro apontou.</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {d.bands.map((b) => (
              <div key={b.band} className={friendlySubcard}>
                <p className="text-xs text-muted-foreground">Suspeita {b.band}</p>
                <p className="text-lg font-bold">{pct(b.rate)}</p>
                <p className="text-xs text-muted-foreground">o lado do dinheiro venceu em {b.focusWon} de {b.withFocus}{b.ci95 ? ` · intervalo de 95%: ${pct(b.ci95[0])} a ${pct(b.ci95[1])}` : ""}</p>
              </div>
            ))}
          </div>
          <div className={friendlySubcard}>
            <p className="text-sm font-semibold">Entradas simuladas ({d.paper.version})</p>
            <p className="text-sm">{d.paper.total} registrada(s): {d.paper.won} ganha(s), {d.paper.lost} perdida(s), {d.paper.pending} aguardando · resultado simulado US$ {d.paper.profitUsd.toFixed(2).replace(".", ",")}</p>
            <p className="text-xs text-muted-foreground">Teste pré-registrado: lido uma única vez quando houver {d.paper.target} entradas. Até lá, nenhum número aqui é conclusão.</p>
          </div>
          <p className="text-xs text-muted-foreground">O lado do dinheiro vencer não prova manipulação: favoritos atraem mais dinheiro. A comparação justa, que desconta o preço pago, é a das entradas simuladas.</p>
        </div>
      )}
    </section>
  );
}
