import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getFaceitForm } from "@/lib/faceit-form.functions";

/** Individual FACEIT form of each roster (context only, not a model input). */
export function FaceitFormPanel({ team1Id, team2Id, team1, team2 }: { team1Id: string | null; team2Id: string | null; team1: string; team2: string }) {
  const fetch = useServerFn(getFaceitForm);
  const q = useQuery({ queryKey: ["faceit_form_v1", team1Id, team2Id], queryFn: () => fetch({ data: { team1Id, team2Id } }), staleTime: 30 * 60_000 });
  const rows = q.data ?? [];
  if (!rows.some((r) => r.players.length)) return null;
  const name = (id: string) => (id === team1Id ? team1 : team2);
  return (
    <div className="mt-3 space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Forma individual FACEIT (últimas 20 partidas na plataforma)</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((t) => (
          <div key={t.teamId} className="rounded-md border p-2 text-xs">
            <p className="mb-1 font-semibold">{name(t.teamId)} <span className="font-normal text-muted-foreground">· Elo médio {t.avgElo ?? "—"} · K/D {t.avgKd ?? "—"} · ADR {t.avgAdr ?? "—"}</span></p>
            {t.players.length === 0 ? <p className="text-muted-foreground">Sem jogadores com FACEIT verificado.</p> : t.players.map((p) => (
              <div key={p.nickname} className="flex justify-between gap-2 tabular-nums">
                <span className="truncate">{p.nickname}</span>
                <span className="text-muted-foreground">{p.elo ?? "—"} · K/D {p.kd ?? "—"} · ADR {p.adr ?? "—"}{p.winRate != null ? ` · ${Math.round(p.winRate * 100)}% V` : ""}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">Partidas FACEIT não são jogos oficiais: é só contexto de forma individual, nunca entra no palpite. Fonte: FACEIT Data API.</p>
    </div>
  );
}
