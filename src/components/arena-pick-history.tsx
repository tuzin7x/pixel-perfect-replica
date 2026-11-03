import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getMyArenaPicks } from "@/lib/arena-picks.functions";
import { OUTCOME_LABEL, SETTLE_REASON_LABEL, type ArenaOutcome } from "@/lib/arena/ledger-rules";
import { formatDateTime } from "@/lib/format";

const FILTERS: (ArenaOutcome | "all")[] = ["all", "pending", "won", "lost", "void"];
const TONE: Record<ArenaOutcome, string> = {
  pending: "text-muted-foreground", won: "text-success", lost: "text-destructive", void: "text-muted-foreground",
};

export function ArenaPickHistory({ tz }: { tz: string }) {
  const fetchPicks = useServerFn(getMyArenaPicks);
  const q = useQuery({ queryKey: ["arena_my_picks"], queryFn: () => fetchPicks(), staleTime: 30_000, retry: 1 });
  const [filter, setFilter] = useState<ArenaOutcome | "all">("all");
  const rows = (q.data?.picks ?? []).filter((p) => filter === "all" || p.outcome === filter);
  const c = q.data?.counts;
  const resolved = c ? c.won + c.lost : 0;

  return (
    <section className="mt-8" aria-labelledby="arena-history-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="arena-history-title" className="text-sm font-bold">Meus palpites</h2>
          <p className="text-[11px] text-muted-foreground">Privados: só você vê. Unidades virtuais, sem dinheiro real e sem odds. XP ainda não é contado.</p>
        </div>
        {c && <p className="font-mono text-[11px] text-muted-foreground">
          {c.won}V · {c.lost}D · {c.void} anulados · {c.pending} pendentes
          {resolved > 0 && <> · acerto {Math.round((c.won / resolved) * 100)}% de {resolved}</>}
        </p>}
      </div>
      <div role="tablist" aria-label="Filtrar por situação" className="mt-3 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={cn("rounded-md border px-2.5 py-1 text-xs", filter === f ? "border-primary bg-primary/15 text-primary" : "border-border/70 text-muted-foreground")}>
            {f === "all" ? "Todos" : OUTCOME_LABEL[f]}{c ? " " + (f === "all" ? q.data!.picks.length : c[f]) : ""}
          </button>
        ))}
      </div>
      {q.isPending ? <div className="mt-3 space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div> :
       q.isError ? <Card role="alert" className="mt-3 p-4 text-sm text-destructive">Não foi possível carregar seus palpites.
         <Button size="sm" variant="outline" className="ml-2" onClick={() => void q.refetch()}>Tentar novamente</Button></Card> :
       rows.length === 0 ? <Card className="mt-3 p-4 text-sm text-muted-foreground">
         {filter === "all" ? <>Nenhum palpite ainda. Abra uma partida agendada em <Link to="/partidas" className="text-primary hover:underline">Partidas</Link> para registrar o seu.</> : "Nenhum palpite nesta situação."}
       </Card> :
       <ul className="mt-3 space-y-2">
         {rows.map((p) => (
           <li key={p.id}>
             <Link to="/partidas/$matchId" params={{ matchId: p.matchId }}
               className="block rounded-lg border border-border/70 bg-card/60 p-3 transition-colors hover:border-border">
               <div className="flex flex-wrap items-center justify-between gap-2">
                 <p className="min-w-0 truncate text-sm font-semibold">{p.team1Name ?? "?"} <span className="text-muted-foreground">vs</span> {p.team2Name ?? "?"}</p>
                 <span className={cn("text-xs font-bold", TONE[p.outcome])}>{OUTCOME_LABEL[p.outcome]}</span>
               </div>
               <p className="mt-0.5 text-[11px] text-muted-foreground">
                 {p.format} · {p.tournamentName ?? "Torneio não informado"} · início {formatDateTime(p.scheduledAt, tz)}
               </p>
               <p className="mt-1 text-xs">
                 Escolha: <span className="font-semibold text-success">{p.pickedName ?? "?"}</span> · {p.stakeUnits} u · sem odds
                 {p.settleReason && <span className="text-muted-foreground"> · {SETTLE_REASON_LABEL[p.settleReason] ?? p.settleReason}</span>}
               </p>
             </Link>
           </li>
         ))}
       </ul>}
    </section>
  );
}
