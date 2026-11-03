import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarCheck, ChevronRight, Coins, Lock, Target, Trophy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getPregameOpinionHistory } from "@/lib/pregame-opinions.functions";
import { getMyArenaPicks } from "@/lib/arena-picks.functions";
import { computeArenaStats, pct } from "@/lib/arena/stats";

const fmtPct = (v: number | null) =>
  v === null ? "—" : (Math.round(v * 1000) / 10).toLocaleString("pt-BR") + "%";

function RailCard({
  title,
  icon: Icon,
  to,
  toLabel,
  children,
}: {
  title: string;
  icon: typeof Target;
  to?: "/bot-winrate" | "/arena";
  toLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden border-border/70 bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <h2 className="flex min-w-0 items-center gap-2 font-display text-xs font-bold uppercase tracking-wider">
          <Icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{title}</span>
        </h2>
        {to && (
          <Link
            to={to}
            className="inline-flex shrink-0 items-center text-[11px] font-semibold text-primary hover:underline"
          >
            {toLabel}
            <ChevronRight className="size-3" aria-hidden="true" />
          </Link>
        )}
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}

/** Real 7x Bot ledger (pregame_opinions), same query/cache as the Bot WinRate page. */
export function BotPerformanceRail() {
  const fetch = useServerFn(getPregameOpinionHistory);
  const q = useQuery({
    queryKey: ["pregame_opinions_v2", "all", "all", 0, "all", "all", "", null, null],
    queryFn: () => fetch({ data: { period: "all", status: "all", page: 0 } }),
    staleTime: 60_000,
    retry: 0,
  });
  const st = q.data?.stats;
  const recent = (q.data?.rows ?? [])
    .filter((r) => r.outcome === "won" || r.outcome === "lost")
    .slice(0, 5);
  return (
    <RailCard title="Desempenho do 7x Bot" icon={Target} to="/bot-winrate" toLabel="Bot WinRate">
      {q.isPending ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-10" />
          <Skeleton className="h-16" />
        </div>
      ) : q.isError || !q.data?.ready ? (
        <p role="alert" className="text-xs text-muted-foreground">
          Desempenho indisponível agora. Os jogos continuam acessíveis.
        </p>
      ) : !st || st.picks === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum palpite pré-jogo registrado ainda.</p>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="font-mono text-3xl font-bold tabular-nums">{fmtPct(st.winrate)}</p>
              <p className="text-[11px] text-muted-foreground">
                {st.resolved
                  ? `acerto em ${st.resolved} resolvidos (V+D)`
                  : "sem resultados oficiais ainda"}
              </p>
            </div>
            <p className="text-right font-mono text-sm font-semibold tabular-nums">
              <span className="text-success">{st.won}V</span> ·{" "}
              <span className="text-destructive">{st.lost}D</span>
            </p>
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-1.5 text-center">
            {(
              [
                ["Pendentes", st.pending],
                ["Anulados", st.voids],
                ["Abstenções", st.abstained],
              ] as const
            ).map(([k, v]) => (
              <div
                key={k}
                className="rounded-md border border-border/50 bg-background/40 px-1 py-1.5"
              >
                <dt className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                  {k}
                </dt>
                <dd className="font-mono text-sm font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {(q.data.byFormat ?? []).length > 0 && (
            <table className="mt-3 w-full text-[11px]">
              <caption className="sr-only">Acerto por formato</caption>
              <tbody>
                {q.data.byFormat
                  .filter((f) => f.format !== "unknown")
                  .map((f) => (
                    <tr key={f.format} className="border-t border-border/50">
                      <th scope="row" className="py-1.5 text-left font-semibold">
                        {f.format}
                      </th>
                      <td className="py-1.5 text-right font-mono tabular-nums text-muted-foreground">
                        {f.won}V · {f.lost}D
                      </td>
                      <td className="py-1.5 pl-2 text-right font-mono tabular-nums">
                        {f.resolved ? fmtPct(f.winrate) : "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          {recent.length > 0 && (
            <div className="mt-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                Últimos resultados oficiais
              </p>
              <ul className="mt-1 space-y-1">
                {recent.map((r) => (
                  <li key={r.id}>
                    <Link
                      to="/partidas/$matchId"
                      params={{ matchId: r.matchId }}
                      className="flex items-center gap-2 rounded px-1 py-0.5 text-[11px] hover:bg-accent"
                    >
                      <span
                        className={cn(
                          "w-4 shrink-0 font-mono font-bold",
                          r.outcome === "won" ? "text-success" : "text-destructive",
                        )}
                      >
                        {r.outcome === "won" ? "V" : "D"}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {r.pickedTeamName ?? "—"}{" "}
                        <span className="text-muted-foreground">
                          em {r.team1Name} x {r.team2Name}
                        </span>
                      </span>
                      {r.score && (
                        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                          {r.score}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-[10px] leading-4 text-muted-foreground">
            Só palpites gravados antes do início e liquidados pelo placar oficial. Sem odds, não há
            lucro nem ROI.
          </p>
        </>
      )}
    </RailCard>
  );
}

/** Reserved space: no Coins backend exists yet, so nothing is shown as a balance. */
export function RewardsRail() {
  return (
    <RailCard title="Coins e recompensas" icon={Coins}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-dashed border-primary/40 bg-primary/5">
          <Lock className="size-4 text-primary" aria-hidden="true" />
        </span>
        <div className="min-w-0 text-xs">
          <p className="font-semibold">Em breve</p>
          <p className="mt-0.5 leading-5 text-muted-foreground">
            Saldo de Coins virtuais e calendário de login diário ainda não existem. Nenhum saldo ou
            recompensa é exibido até o registro seguro ficar pronto. Sem compra e sem dinheiro real.
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <div
            key={i}
            className="flex aspect-square items-center justify-center rounded border border-dashed border-border/70 text-muted-foreground/60"
          >
            <CalendarCheck className="size-3" />
          </div>
        ))}
      </div>
    </RailCard>
  );
}

/** The user's own private Arena record (RLS owner-only). */
export function ArenaRail() {
  const fetch = useServerFn(getMyArenaPicks);
  const q = useQuery({
    queryKey: ["arena_my_picks"],
    queryFn: () => fetch(),
    staleTime: 60_000,
    retry: 0,
  });
  const s = q.data ? computeArenaStats(q.data.picks) : null;
  return (
    <RailCard title="Prediction Arena" icon={Trophy} to="/arena" toLabel="Abrir">
      {q.isPending ? (
        <Skeleton className="h-12" />
      ) : q.isError ? (
        <p className="text-xs text-muted-foreground">Seus palpites não carregaram agora.</p>
      ) : !s || s.total === 0 ? (
        <p className="text-xs leading-5 text-muted-foreground">
          Você ainda não palpitou. Abra um jogo agendado e escolha um vencedor com unidades
          virtuais.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 text-center">
          {(
            [
              ["Acerto", pct(s.hitRate)],
              ["V · D", `${s.won} · ${s.lost}`],
              ["Pendentes", String(s.pending)],
            ] as const
          ).map(([k, v]) => (
            <div
              key={k}
              className="rounded-md border border-border/50 bg-background/40 px-1 py-1.5"
            >
              <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                {k}
              </p>
              <p className="font-mono text-sm font-semibold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      )}
    </RailCard>
  );
}
