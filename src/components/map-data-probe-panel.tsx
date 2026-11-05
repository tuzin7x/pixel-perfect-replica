import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { probePandascoreMapData, probeLiquipediaTeamTemplates, probeLiquipediaMatchPages } from "@/lib/map-data-probe.functions";
import { runLiquipediaMapCollection } from "@/lib/map-stats.functions";

/** Admin diagnostic: does the PandaScore plan expose map-level data? Read-only. */
export function MapDataProbePanel() {
  const run = useServerFn(probePandascoreMapData);
  const m = useMutation({ mutationFn: () => run() });
  const tpl = useServerFn(probeLiquipediaTeamTemplates);
  const t = useMutation({ mutationFn: () => tpl() });
  const mp = useServerFn(probeLiquipediaMatchPages);
  const mpm = useMutation({ mutationFn: () => mp() });
  const collect = useServerFn(runLiquipediaMapCollection);
  const c = useMutation({ mutationFn: () => collect() });
  return (
    <section className="mt-6 rounded-xl border border-border/70 bg-card/85 p-5" data-testid="map-probe">
      <h2 className="text-sm font-semibold">Diagnóstico · dados de mapa da PandaScore</h2>
      <p className="mt-1 text-xs text-muted-foreground">Somente leitura (2 chamadas). Verifica se o plano atual entrega mapas, rounds e jogadores por mapa.</p>
      <Button size="sm" className="mt-3" onClick={() => m.mutate()} disabled={m.isPending}>Testar dados de mapa</Button>
      {m.error && <p className="mt-2 text-xs text-destructive">{m.error instanceof Error ? m.error.message : "Falha"}</p>}
      <Button size="sm" variant="outline" className="ml-2 mt-3" onClick={() => c.mutate()} disabled={c.isPending}>Coletar mapas Liquipedia agora</Button>
      <Button size="sm" variant="outline" className="ml-2 mt-3" onClick={() => t.mutate()} disabled={t.isPending}>Testar apelidos de times</Button>
      {t.data && <pre data-testid="tpl-result" className="mt-3 overflow-x-auto rounded bg-background/60 p-3 text-[11px]">{JSON.stringify(t.data, null, 2)}</pre>}
      {t.error && <p className="mt-2 text-xs text-destructive">{t.error instanceof Error ? t.error.message : "Falha"}</p>}
      <Button size="sm" variant="outline" className="ml-2 mt-3" onClick={() => mpm.mutate()} disabled={mpm.isPending}>Testar páginas de partida</Button>
      {mpm.data && <pre data-testid="mp-result" className="mt-3 max-h-96 overflow-auto rounded bg-background/60 p-3 text-[11px]">{JSON.stringify(mpm.data, null, 2)}</pre>}
      {mpm.error && <p className="mt-2 text-xs text-destructive">{mpm.error instanceof Error ? mpm.error.message : "Falha"}</p>}
      {c.error && <p className="mt-2 text-xs text-destructive">{c.error instanceof Error ? c.error.message : "Falha"}</p>}
      {c.data && <pre data-testid="map-collect-result" className="mt-3 overflow-x-auto rounded bg-background/60 p-3 text-[11px]">{JSON.stringify(c.data, null, 2)}</pre>}
      {m.data && <pre data-testid="map-probe-result" className="mt-3 overflow-x-auto rounded bg-background/60 p-3 text-[11px]">{JSON.stringify(m.data, null, 2)}</pre>}
    </section>
  );
}
