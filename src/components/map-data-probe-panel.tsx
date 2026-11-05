import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { probePandascoreMapData } from "@/lib/map-data-probe.functions";

/** Admin diagnostic: does the PandaScore plan expose map-level data? Read-only. */
export function MapDataProbePanel() {
  const run = useServerFn(probePandascoreMapData);
  const m = useMutation({ mutationFn: () => run() });
  return (
    <section className="mt-6 rounded-xl border border-border/70 bg-card/85 p-5" data-testid="map-probe">
      <h2 className="text-sm font-semibold">Diagnóstico · dados de mapa da PandaScore</h2>
      <p className="mt-1 text-xs text-muted-foreground">Somente leitura (2 chamadas). Verifica se o plano atual entrega mapas, rounds e jogadores por mapa.</p>
      <Button size="sm" className="mt-3" onClick={() => m.mutate()} disabled={m.isPending}>Testar dados de mapa</Button>
      {m.error && <p className="mt-2 text-xs text-destructive">{m.error instanceof Error ? m.error.message : "Falha"}</p>}
      {m.data && <pre data-testid="map-probe-result" className="mt-3 overflow-x-auto rounded bg-background/60 p-3 text-[11px]">{JSON.stringify(m.data, null, 2)}</pre>}
    </section>
  );
}
