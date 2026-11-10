import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, XCircle, Lightbulb } from "lucide-react";
import { Card } from "@/components/ui/card";
import { QueryErrorNotice } from "@/components/query-error";
import { getModelVotes } from "@/lib/model-agreement.functions";
import { modelAgreement } from "@/lib/engine/model-agreement";
import { fmtHoursBr } from "@/lib/engine/evidence-coverage";
import type { PregameInsight } from "@/lib/engine/pregame";
import { DEFAULT_TZ, formatDateTime, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const NF = "não encontrado";

/** "Por que esse palpite": factors with real numbers, each with its date or
 * source window ("não encontrado" when missing), and how many independent
 * recorded models favour the same side (with their recording time).
 * Display only; never changes the pick. */
export function WhyPickPanel({ matchId, insight, pickName, team1, team2, tz = DEFAULT_TZ }: {
  matchId: string; insight: PregameInsight | undefined; pickName: string | null; team1: string; team2: string; tz?: string;
}) {
  const fetch = useServerFn(getModelVotes);
  const q = useQuery({ queryKey: ["model_votes_v2", matchId], queryFn: () => fetch({ data: { matchId } }), staleTime: 10 * 60_000, enabled: !!pickName });
  if (!pickName || !insight) return null;
  const side: "team1" | "team2" = pickName === team1 ? "team1" : "team2";
  const ag = modelAgreement(q.data ?? [], side);
  const me = side === "team1" ? insight.form1 : insight.form2, op = side === "team1" ? insight.form2 : insight.form1;
  const opp = side === "team1" ? team2 : team1;
  const h2hMe = side === "team1" ? insight.h2h.team1Wins : insight.h2h.team2Wins;
  const rMe = side === "team1" ? insight.rank1 : insight.rank2, rOp = side === "team1" ? insight.rank2 : insight.rank1;
  const d = insight.evidenceDates;
  const formUntil = d?.formUntil ? " até " + formatDay(d.formUntil, tz) : "";
  const cal = insight.calendarContext;
  const calMe = cal ? (side === "team1" ? cal.team1 : cal.team2) : null, calOp = cal ? (side === "team1" ? cal.team2 : cal.team1) : null;
  // Rest with the 48h load beside it (same window as the ensemble's load48h; display only).
  const rest = (c: typeof calMe) => (c && c.hoursSincePrevious !== null
    ? fmtHoursBr(c.hoursSincePrevious) + " (" + c.last24h + " jogo(s) em 24h" + (c.last48h !== undefined ? ", carga 48 h: " + c.last48h : "") + ")" : NF);
  const agendaAt = d?.computedAt ? ", agenda lida em " + formatDateTime(d.computedAt, tz) : "";
  const mapsMe = d ? (side === "team1" ? d.maps1 : d.maps2) : null, mapsOp = d ? (side === "team1" ? d.maps2 : d.maps1) : null;
  const obsMe = d ? (side === "team1" ? d.rosterObservedAt1 : d.rosterObservedAt2) : null, obsOp = d ? (side === "team1" ? d.rosterObservedAt2 : d.rosterObservedAt1) : null;
  const factors: { ok: boolean | null; text: string }[] = [
    { ok: me.played && op.played ? me.wins / me.played >= op.wins / op.played : null,
      text: `Forma (PandaScore, últimas ${Math.max(me.played, op.played) || 10}${formUntil}): ${pickName} ${me.wins}V em ${me.played} séries · ${opp} ${op.wins}V em ${op.played}.` },
    ...(insight.h2h.total ? [{ ok: h2hMe * 2 >= insight.h2h.total, text: `Confronto direto (PandaScore${formUntil}): ${h2hMe}–${insight.h2h.total - h2hMe} para ${pickName} (${insight.h2h.total} séries).` }] : []),
    { ok: rMe && rOp ? rMe.position < rOp.position : rMe ? true : null,
      text: rMe || rOp
        ? `Ranking Valve (edição de ${formatDay(insight.rankingDate, tz)}): ${pickName} ${rMe ? "#" + rMe.position : "sem ranking"} · ${opp} ${rOp ? "#" + rOp.position : "sem ranking"}.`
        : `Ranking Valve: ${NF} para as duas equipes${insight.rankingDate ? " (edição de " + formatDay(insight.rankingDate, tz) + ")" : ""}.` },
    { ok: null,
      text: `Mapas na Liquipedia (90 dias até o jogo${d?.mapsLatest ? ", último em " + formatDay(d.mapsLatest, tz) : ""}): ${pickName} ${mapsMe ?? NF} · ${opp} ${mapsOp ?? NF}.` },
    { ok: null,
      text: `Descanso e carga (PandaScore, último jogo encerrado ou agendado antes do início${agendaAt}): ${pickName} ${rest(calMe)} · ${opp} ${rest(calOp)}.` },
    { ok: null,
      text: `Elenco (observação PandaScore): ${pickName} ${obsMe ? formatDay(obsMe, tz) : NF} · ${opp} ${obsOp ? formatDay(obsOp, tz) : NF}.` },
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
            {f.ok == null ? <span className="mt-0.5 size-3.5 shrink-0" /> : f.ok ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-label="a favor" /> : <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-label="contra" />}
            <span>{f.text}</span>
          </li>
        ))}
      </ul>
      {ag.total > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Modelos gravados antes do jogo (chance de {pickName})</p>
          {ag.votes.map((v) => (
            <div key={v.version} className="flex items-center gap-2 text-xs">
              <span className="flex w-36 shrink-0 flex-col" title={v.version}>
                <span className="truncate">{v.label}{v.research && <span className="text-[10px] text-muted-foreground"> · teste</span>}</span>
                <span className="truncate text-[10px] text-muted-foreground">gravado {v.recordedAt ? formatDateTime(v.recordedAt, tz) : NF}</span>
              </span>
              <div className="relative h-1.5 flex-1 overflow-hidden rounded bg-muted">
                <div className={cn("absolute inset-y-0 left-0", v.agrees ? "bg-success/70" : "bg-destructive/60")} style={{ width: `${v.pSide * 100}%` }} />
              </div>
              <span className="w-10 text-right font-mono tabular-nums">{pct(v.pSide)}</span>
            </div>
          ))}
          <p className="text-[10px] text-muted-foreground">Horário = quando cada previsão foi gravada (antes do jogo). Os modelos "teste" ainda estão sendo provados com jogos reais e não decidem o palpite. Nenhum usa odds.</p>
        </div>
      )}
      {q.isPending && <p className="text-[11px] text-muted-foreground" role="status">Carregando os modelos gravados antes do jogo…</p>}
      {q.isError && <QueryErrorNotice what="os votos dos modelos" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />}
      {q.isSuccess && ag.total === 0 && <p className="text-[11px] text-muted-foreground">Nenhum modelo gravou previsão para este jogo antes do início.</p>}
    </Card>
  );
}
