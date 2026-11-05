import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getActivePlayerCoverage, runActiveRosterImport, runFaceitDiscoveryBurst } from "@/lib/active-players.functions";

/** Admin: grow the database of ACTIVE pro players and their verified FACEIT identities. */
export function ActivePlayersPanel() {
  const qc = useQueryClient();
  const covFn = useServerFn(getActivePlayerCoverage);
  const cov = useQuery({ queryKey: ["active_players_cov"], queryFn: () => covFn(), staleTime: 30_000 });
  const imp = useServerFn(runActiveRosterImport), disc = useServerFn(runFaceitDiscoveryBurst);
  const a = useMutation({ mutationFn: () => imp(), onSuccess: () => qc.invalidateQueries({ queryKey: ["active_players_cov"] }) });
  const b = useMutation({ mutationFn: () => disc(), onSuccess: () => qc.invalidateQueries({ queryKey: ["active_players_cov"] }) });
  const c = cov.data;
  return (
    <section className="mt-6 rounded-xl border border-border/70 bg-card/85 p-5" data-testid="active-players">
      <div className="flex items-center gap-2"><Users className="size-5 text-primary-glow" aria-hidden="true" /><h2 className="text-sm font-semibold">Jogadores ativos · elencos e FACEIT</h2></div>
      <p className="mt-1 text-xs text-muted-foreground">Ativos = elenco atual de times com jogo nos últimos 90 dias (PandaScore). A ligação ao FACEIT só é automática quando a SteamID oficial confere; o resto fica como candidato para revisão.</p>
      {c && <p className="mt-2 text-xs" data-testid="coverage">Jogadores no banco: <b>{c.players}</b> · com FACEIT verificado: <b>{c.faceitLinked}</b> · candidatos aguardando revisão: <b>{c.pendingCandidates}</b>{c.lastImport?.details?.remaining !== undefined ? ` · times ativos sem elenco restantes: ${c.lastImport.details.remaining}` : ""}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => a.mutate()} disabled={a.isPending}>Importar elencos ativos</Button>
        <Button size="sm" variant="outline" onClick={() => b.mutate()} disabled={b.isPending}>Ligar jogadores ao FACEIT (lote)</Button>
      </div>
      {(a.data || a.error) && <pre data-testid="import-result" className="mt-2 overflow-x-auto rounded bg-background/60 p-2 text-[11px]">{a.error ? String(a.error) : JSON.stringify({ ...a.data, emptyTeamIds: undefined })}</pre>}
      {(b.data || b.error) && <pre data-testid="discovery-result" className="mt-2 overflow-x-auto rounded bg-background/60 p-2 text-[11px]">{b.error ? String(b.error) : JSON.stringify(b.data)}</pre>}
    </section>
  );
}
