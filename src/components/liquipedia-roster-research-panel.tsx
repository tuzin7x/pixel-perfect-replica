import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getLiquipediaTeamCandidates, linkLiquipediaTeam } from "@/lib/liquipedia-rosters.functions";

/** Admin page only. Page IDs avoid conflating an org with its academy/other game. */
export function LiquipediaRosterResearchPanel() {
  const read = useServerFn(getLiquipediaTeamCandidates), link = useServerFn(linkLiquipediaTeam), qc = useQueryClient();
  const q = useQuery({ queryKey: ["liquipedia_research_teams"], queryFn: () => read(), staleTime: 60_000 });
  const [teamId, setTeamId] = useState(""), [pageId, setPageId] = useState(""), [confirmed, setConfirmed] = useState(false);
  const save = useMutation({ mutationFn: () => link({ data: { teamId, pageId, identityConfirmed: confirmed } }),
    onSuccess: () => { toast.success("Identidade Liquipedia registrada. A pesquisa pode ser iniciada no cartão da fonte.");
      setConfirmed(false); void qc.invalidateQueries({ queryKey: ["data_sync_logs"] }); },
    onError: (e: Error) => toast.error(e.message) });
  return <Card className="mb-8 space-y-3 p-5">
    <h2 className="font-semibold">Liquipedia · histórico de elencos em pesquisa</h2>
    <p className="text-xs text-muted-foreground">Coleta somente para equipes com jogos nas próximas 48 h. Confira a identidade exata da equipe e da página,
      incluindo academia ou reservas. Os dados ficam separados dos modelos e palpites.</p>
    {q.isPending && <p className="text-xs text-muted-foreground">Consultando equipes elegíveis…</p>}
    {q.isError && <p className="text-xs text-destructive">Não foi possível listar equipes para revisão.</p>}
    {q.data?.available === false && <p className="text-xs text-muted-foreground">Estrutura de pesquisa ainda indisponível no banco.</p>}
    {q.data?.available && <div className="space-y-3">
      <label className="block space-y-1 text-xs">Equipe com jogo nas próximas 48 h
        <select className="block w-full rounded-md border border-input bg-background p-2" value={teamId}
          onChange={e => { setTeamId(e.target.value); setConfirmed(false); }}>
          <option value="">Selecione a equipe</option>
          {q.data.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      {!q.data.teams.length && <p className="text-xs text-muted-foreground">Nenhuma equipe elegível neste momento.</p>}
      <label className="block space-y-1 text-xs">ID numérico da página Counter-Strike na Liquipedia
        <Input inputMode="numeric" value={pageId} onChange={e => { setPageId(e.target.value.trim()); setConfirmed(false); }} placeholder="ID mostrado em Informações da página" />
      </label>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Confirmei que essa página corresponde exatamente à equipe selecionada.</label>
      <Button size="sm" disabled={!teamId || !/^[1-9][0-9]{0,9}$/.test(pageId) || !confirmed || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "Verificando página…" : "Registrar identidade revisada"}
      </Button>
    </div>}
    <p className="text-xs text-muted-foreground">Fonte: Liquipedia e seus colaboradores, <a className="underline" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>.
      Datas e papéis são extraídos e normalizados; informações ambíguas permanecem indicadas.</p>
  </Card>;
}
