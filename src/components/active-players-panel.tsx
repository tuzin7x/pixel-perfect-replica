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
      <p className="mt-1 text-xs text-muted-foreground">Ativos = elencos de times com partidas recentes (PandaScore). O FACEIT é pesquisado automaticamente a cada 10 minutos, sem clicar no botão. Só criamos vínculo quando existem provas de identidade suficientes.</p>
      {c && <p className="mt-2 text-xs" data-testid="coverage">Jogadores no banco: <b>{c.players}</b> · com FACEIT verificado: <b>{c.faceitLinked}</b> · candidatos aguardando revisão: <b>{c.pendingCandidates}</b>{c.lastImport?.details?.remaining !== undefined ? ` · times ativos sem elenco restantes: ${c.lastImport.details.remaining}` : ""}</p>}
      {c?.lastFaceitRun && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="faceit-auto-progress">
          Último lote automático: {new Date(c.lastFaceitRun.started_at).toLocaleString("pt-BR")}
          {" · "}{c.lastFaceitRun.status === "success" ? "Concluído" :
            c.lastFaceitRun.status === "partial" ? "Parcial" :
            c.lastFaceitRun.status === "running" ? "Em execução" : "Verifique os logs"}
          {" · "}{c.lastFaceitRun.items_fetched ?? 0} examinados
          {" · "}{c.lastFaceitRun.items_upserted ?? 0} vinculados
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => a.mutate()} disabled={a.isPending}>Importar elencos ativos</Button>
        <Button size="sm" variant="outline" onClick={() => b.mutate()} disabled={b.isPending}>Verificar lote extra agora</Button>
      </div>
      {(a.data || a.error) && <pre data-testid="import-result" className="mt-2 overflow-x-auto rounded bg-background/60 p-2 text-[11px]">{a.error ? String(a.error) : JSON.stringify({ ...a.data, emptyTeamIds: undefined })}</pre>}
      {(b.data || b.error) && (
        <div data-testid="discovery-result" className="mt-2 text-xs text-muted-foreground">
          {b.error ? String(b.error) : (
            <>
              Lote extra: <strong>{b.data?.scanned ?? 0}</strong> examinados,{" "}
              <strong>{b.data?.verified ?? 0}</strong> vínculos,{" "}
              <strong>{b.data?.failures ?? 0}</strong> falhas.
              <details className="mt-1">
                <summary className="cursor-pointer">Detalhes técnicos</summary>
                <pre className="mt-1 max-h-48 overflow-auto rounded bg-background/60 p-2 text-[11px]">
                  {JSON.stringify(b.data, null, 2)}
                </pre>
              </details>
            </>
          )}
        </div>
      )}
    </section>
  );
}
