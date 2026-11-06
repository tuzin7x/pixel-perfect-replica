import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, XCircle, Lightbulb } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getModelVotes } from "@/lib/model-agreement.functions";
import { modelAgreement } from "@/lib/engine/model-agreement";
import type { PregameInsight } from "@/lib/engine/pregame";
import { cn } from "@/lib/utils";

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/** "Por que esse palpite": factors with real numbers and how many independent
 * recorded models favour the same side. Display only; never changes the pick. */
export function WhyPickPanel({ matchId, insight, pickName, team1, team2 }: {
  matchId: string; insight: PregameInsight | undefined; pickName: string | null; team1: string; team2: string;
}) {
  const fetch = useServerFn(getModelVotes);
  const q = useQuery({ queryKey: ["model_votes_v1", matchId], queryFn: () => fetch({ data: { matchId } }), staleTime: 10 * 60_000, enabled: !!pickName });
  if (!pickName || !insight) return null;
  const side: "team1" | "team2" = pickName === team1 ? "team1" : "team2";
  const ag = modelAgreement(q.data ?? [], side);
  const me = side === "team1" ? insight.form1 : insight.form2, op = side === "team1" ? insight.form2 : insight.form1;
  const opp = side === "team1" ? team2 : team1;
  const h2hMe = side === "team1" ? insight.h2h.team1Wins : insight.h2h.team2Wins;
  const rMe = side === "team1" ? insight.rank1 : insight.rank2, rOp = side === "team1" ? insight.rank2 : insight.rank1;
  const factors: { ok: boolean | null; text: string }[] = [
    { ok: me.played && op.played ? me.wins / me.played >= op.wins / op.played : null,
      text: `Forma: ${pickName} ${me.wins}V em ${me.played} séries recentes · ${opp} ${op.wins}V em ${op.played}.` },
    ...(insight.h2h.total ? [{ ok: h2hMe * 2 >= insight.h2h.total, text: `Confronto direto: ${h2hMe}–${insight.h2h.total - h2hMe} para ${pickName} (${insight.h2h.total} séries).` }] : []),
    ...(rMe || rOp ? [{ ok: rMe && rOp ? rMe.position < rOp.position : rMe ? true : null,
      text: `Ranking Valve: ${pickName} ${rMe ? "#" + rMe.position : "sem ranking"} · ${opp} ${rOp ? "#" + rOp.position : "sem ranking"}.` }] : []),
  ];
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <Lightbulb className="size-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-bold">Por que {pickName}?</h3>
        {ag.total > 0 && (
          <span className={cn("ml-auto rounded px-2 py-0.5 text-[11px] font-bold", ag.agree / ag.total >= 0.75 ? "bg-success/15 text-success" : ag.agree / ag.total >= 0.5 ? "bg-warning/15 text-warning" : "bg-destructive/15 text-destructive")}>
            {ag.agree} de {ag.total} modelos concordam
          </span>
        )}
      </div>
      <ul className="space-y-1 text-xs">
        {factors.map((f, i) => (
          <li key={i} className="flex gap-1.5">
            {f.ok == null ? <span className="mt-0.5 size-3.5 shrink-0" /> : f.ok ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />}
            <span>{f.text}</span>
          </li>
        ))}
      </ul>
      {ag.total > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Modelos gravados antes do jogo (chance de {pickName})</p>
          {ag.votes.map((v) => (
            <div key={v.version} className="flex items-center gap-2 text-xs">
              <span className="w-36 shrink-0 truncate">{v.label}{v.research && <span className="text-[10px] text-muted-foreground"> · teste</span>}</span>
              <div className="relative h-1.5 flex-1 overflow-hidden rounded bg-muted">
                <div className={cn("absolute inset-y-0 left-0", v.agrees ? "bg-success/70" : "bg-destructive/60")} style={{ width: `${v.pSide * 100}%` }} />
              </div>
              <span className="w-10 text-right font-mono tabular-nums">{pct(v.pSide)}</span>
            </div>
          ))}
          <p className="text-[10px] text-muted-foreground">Os modelos "teste" ainda estão sendo provados com jogos reais e não decidem o palpite. Nenhum usa odds.</p>
        </div>
      )}
    </Card>
  );
}
