import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { getDataCoverageReport } from "@/lib/admin.functions";
import type { CoverageCell } from "@/lib/engine/data-coverage";

/** Factors shown (counts only, never a chance to win; R29). */
const SHOWN = [["maps", "Mapas"], ["roster", "Elenco"], ["players", "Jogadores"], ["ranking", "Ranking"], ["model", "Previsão"], ["h2h", "H2H"]] as const;
const TIER_ORDER = ["S", "A", "B", "C", "outros", "todos"];
const pct = (x: number | undefined) => (x === undefined ? "—" : Math.round(x * 100) + "%");

/**
 * Admin diagnostic (re-audit item 19, 2026-11-14): coverage of the free data per week and tier, from the
 * coverage matrices frozen with each analysed fixture, and the factors whose availability fell. Read only
 * on demand (one read of pregame_analyses): no provider is called and no quota is spent.
 */
export function DataCoveragePanel() {
  const run = useServerFn(getDataCoverageReport);
  const m = useMutation({ mutationFn: () => run() });
  const r = m.data?.report ?? null;
  const latest = r?.cells.reduce((acc, c) => (c.period > acc ? c.period : acc), "") ?? "";
  const rows: CoverageCell[] = r ? TIER_ORDER.map((t) => r.cells.find((c) => c.period === latest && c.tier === t)).filter((c): c is CoverageCell => !!c) : [];
  return (
    <section className="mt-6 rounded-xl border border-border/70 bg-card/85 p-5" data-testid="data-coverage">
      <h2 className="text-sm font-semibold">Cobertura dos dados gratuitos · por semana e tier</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Somente leitura (uma consulta às análises pré-jogo congeladas). Mostra a parcela de jogos com cada fonte disponível e as fontes que caíram 20 pontos ou mais na última semana.
      </p>
      <Button size="sm" className="mt-3" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Lendo…" : "Ler cobertura"}</Button>
      {m.error && <p className="mt-2 text-xs text-destructive">{m.error instanceof Error ? m.error.message : "Falha"}</p>}
      {m.isSuccess && !r && <p className="mt-2 text-xs text-amber-500">Leitura indisponível agora; nenhuma cobertura foi assumida.</p>}
      {r && <div className="mt-3 space-y-2 text-xs">
        <p className="text-muted-foreground">{r.fixtures} jogos analisados de {r.from.slice(0, 10)} a {r.to.slice(0, 10)} · semana iniciada em {latest}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left">
            <thead><tr className="text-muted-foreground"><th className="py-1 pr-2">Tier</th><th className="pr-2">Jogos</th>{SHOWN.map(([, label]) => <th key={label} className="pr-2">{label}</th>)}</tr></thead>
            <tbody>{rows.map((c) => <tr key={c.tier} data-tier={c.tier}>
              <td className="py-1 pr-2 font-medium">{c.tier}</td><td className="pr-2 tabular-nums">{c.n}</td>
              {SHOWN.map(([f]) => <td key={f} className="pr-2 tabular-nums">{pct(c.share[f]?.available)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {r.drift.length ? <ul className="space-y-1 text-amber-500" data-testid="coverage-drift">{r.drift.map((d) =>
          <li key={d.tier + d.factor}>Queda em {d.factor} (tier {d.tier}): {pct(d.before)} → {pct(d.after)} ({d.nBefore} → {d.nAfter} jogos)</li>)}</ul>
          : <p className="text-muted-foreground">Nenhuma queda de 20 pontos ou mais na última semana.</p>}
        <p className="text-muted-foreground">
          "Previsão" mudou de significado em 14/11 (auditoria Z4): antes media se havia modelo aprovado no holdout; agora mede se há previsão gravada antes do jogo. Semanas anteriores não são comparáveis nesse fator.
        </p>
      </div>}
    </section>
  );
}
