import { useQuery } from "@tanstack/react-query";
import { QueryErrorNotice } from "@/components/query-error";
import { useServerFn } from "@tanstack/react-start";
import { Users } from "lucide-react";
import { getMatchPlayerForm } from "@/lib/player-form.functions";

const n = (v: number | null | undefined, d = 2) => (typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: d }) : "—");

/** Individual form of each lineup from verified FACEIT identities (not official pro matches). */
export function PlayerFormPanel({ matchId, team1, team2 }: { matchId: string; team1: string; team2: string }) {
  const fetch = useServerFn(getMatchPlayerForm);
  const q = useQuery({ queryKey: ["player_form_v1", matchId], queryFn: () => fetch({ data: { matchId } }), staleTime: 10 * 60_000 });
  const teams = q.data?.teams ?? [];
  const any = teams.some((t: any) => t.players.some((p: any) => p.elo !== null));
  return (
    <section className="mt-5 rounded-xl border border-border/70 bg-card/85 p-4 md:p-5" aria-label="Forma individual dos jogadores">
      <div className="flex items-center gap-2">
        <Users className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Forma individual · FACEIT</h2>
      </div>
      {q.isPending && <p className="mt-3 text-sm text-muted-foreground" role="status">Carregando…</p>}
      {q.isError && <QueryErrorNotice className="mt-3" what="a forma dos jogadores" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />}
      {q.isSuccess && !any && (
        <p className="mt-3 text-sm text-muted-foreground">Ainda não há jogadores destas equipes com identidade FACEIT confirmada. A ligação é feita só por SteamID verificada.</p>
      )}
      {any && (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          {teams.map((t: any, i: number) => (
            <div key={t.teamId}>
              <p className="mb-1 text-sm font-semibold">{i === 0 ? team1 : team2}</p>
              <table className="w-full text-xs">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1">Jogador</th><th>Elo</th><th>K/D (20)</th><th>ADR</th><th>Vitórias</th></tr></thead>
                <tbody className="divide-y divide-border/50">
                  {t.players.map((p: any) => (
                    <tr key={p.nickname}>
                      <td className="py-1.5 font-medium">{p.sourceUrl ? <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 min-w-11 items-center hover:underline sm:min-h-0 sm:min-w-0">{p.nickname}</a> : p.nickname}{p.standin && <span className="ml-1 text-warning">(reserva)</span>}</td>
                      <td className="tabular-nums">{p.elo ?? "—"}</td>
                      <td className={"tabular-nums " + (p.recent?.kd >= 1.2 ? "text-success" : p.recent?.kd !== undefined && p.recent?.kd < 0.95 ? "text-destructive" : "")}>{n(p.recent?.kd)}</td>
                      <td className="tabular-nums">{n(p.recent?.adr, 1)}</td>
                      <td className="tabular-nums">{p.recent?.winRate != null ? Math.round(p.recent.winRate * 100) + "%" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground md:col-span-2">
            Últimas 20 partidas de cada jogador no FACEIT (fora dos campeonatos oficiais), registradas antes do jogo. Sinal de fase individual, não estatística oficial; ainda não entra no cálculo do palpite.
          </p>
        </div>
      )}
    </section>
  );
}
