import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldAlert, Siren } from "lucide-react";
import { getIntegrityBoard, getIntegrityReport } from "@/lib/integrity-monitor.functions";
import {
  PAPER_RULE,
  STAGE_LABEL,
  VERDICT_LABEL,
  shortWallet,
  usd,
  pct,
  type IntegrityUpdate,
  type PaperEntry,
  type StageSummary,
  type Verdict,
} from "@/lib/engine/match-integrity";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { OrderTicketPanel } from "@/features/operations/order-ticket-panel";
import { MoneyFlowStory } from "./money-flow-story";
import { MatchBettorsPanel } from "./match-bettors-panel";
import { AnomalyLab } from "./anomaly-lab";
import { MonitorValidation } from "./monitor-validation";
import {
  TerminalPageIntro,
  TerminalEmpty,
  friendlyCard,
  friendlySubcard,
} from "./terminal-friendly";
import { TerminalState, terminalDate } from "./terminal-shared";

const VERDICT_TONE: Record<Verdict, string> = {
  baixa: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  moderada: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  alta: "border-orange-500/50 bg-orange-500/10 text-orange-300",
  extremamente_alta: "border-red-500/60 bg-red-500/15 text-red-300",
};

const iso = (ms: number) => new Date(ms).toISOString();

function VerdictBadge({ verdict, score }: { verdict: Verdict; score: number }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold " +
        VERDICT_TONE[verdict]
      }
    >
      {score}/100 · {VERDICT_LABEL[verdict]}
    </span>
  );
}

const DISCLAIMER =
  "O índice de 0 a 100 mede quantos sinais suspeitos aparecem no fluxo de dinheiro e quão fortes eles são. Não é prova de manipulação nem uma probabilidade calibrada: ainda não existe uma base de jogos de CS2 comprovadamente manipulados com dados da Polymarket para calibrar.";

function EntryLine({ entry, timezone }: { entry: PaperEntry; timezone: string }) {
  const res =
    entry.result === "pending"
      ? "aguardando resultado"
      : entry.result === "won"
        ? `ganhou ${usd(entry.profitUsd ?? 0)}`
        : `perdeu ${usd(-(entry.profitUsd ?? 0))}`;
  return (
    <p className="text-sm text-muted-foreground">
      Entrada simulada ({entry.version}): {usd(entry.stakeUsd)} em{" "}
      <strong className="text-foreground">{entry.team}</strong> · {entry.marketLabel} a{" "}
      {pct(entry.price)} em {terminalDate(iso(entry.enteredAt), timezone)} (
      {STAGE_LABEL[entry.stage]}, índice {entry.score})
      {entry.clv != null && (
        <>
          {" "}
          · CLV {entry.clv >= 0 ? "+" : ""}
          {(entry.clv * 100).toFixed(1)}%
        </>
      )}{" "}
      · {res}.
    </p>
  );
}

export function IntegrityBoardView() {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({
    queryKey: ["integrity", "board"],
    queryFn: () => read(),
    staleTime: 60_000,
    refetchInterval: 120_000,
    meta: { persist: false },
  });
  const rows = q.data?.rows ?? [];
  const [only, setOnly] = useState<"all" | "alert">("all");
  const shown = only === "alert" ? rows.filter((r) => r.score >= 45) : rows;
  const entries = rows.map((r) => r.entry).filter((e): e is PaperEntry => !!e);
  const settled = entries.filter((e) => e.result !== "pending");
  const profit = settled.reduce((s, e) => s + (e.profitUsd ?? 0), 0);
  const clvs = entries.map((e) => e.clv).filter((x): x is number => x != null);
  return (
    <div className="space-y-5">
      <TerminalPageIntro
        eyebrow="Monitor de integridade"
        title="Suspeita de match-fixing"
        description="Cada partida de CS2 vinculada à Polymarket é lida em três etapas (horas antes, minutos antes e ao vivo): volume, lado do dinheiro, mercado e mapa, wallets grandes, preço e concentração."
        icon={Siren}
      >
        <p className="text-xs text-muted-foreground">{DISCLAIMER}</p>
      </TerminalPageIntro>
      <section className={friendlyCard} aria-label="Entradas simuladas">
        <h2 className="font-bold">Entradas simuladas ({PAPER_RULE.version})</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Regra pré-registrada: na primeira verificação com índice ≥ {PAPER_RULE.minScore},{" "}
          {usd(PAPER_RULE.stakeUsd)} no lado do dinheiro suspeito, no mercado com mais fluxo para
          ele, ao último preço + 1 c, com a taxa da Polymarket. Nenhuma aposta real: a Polymarket
          não permite abrir posição a partir do Brasil.
        </p>
        <p className="mt-2 text-sm">
          {entries.length} entrada(s) nesta janela · {settled.length} liquidada(s) · resultado{" "}
          {usd(profit)}
          {clvs.length
            ? ` · CLV médio ${((clvs.reduce((s, x) => s + x, 0) / clvs.length) * 100).toFixed(1)}%`
            : ""}
          . A leitura do teste é feita só com 150 entradas.
        </p>
      </section>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtro">
        {(["all", "alert"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setOnly(k)}
            aria-pressed={only === k}
            className={
              "min-h-10 rounded-lg border px-3 text-sm font-semibold " +
              (only === k ? "border-primary bg-primary/15" : "border-border")
            }
          >
            {k === "all" ? "Todas" : "Alta suspeita ou mais"}
          </button>
        ))}
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="o monitor" />
      {!q.isLoading && !q.isError && !shown.length && (
        <TerminalEmpty title="Nenhuma partida nesta lista">
          O monitor lê só partidas com mercado da Polymarket já vinculado e operações coletadas.
        </TerminalEmpty>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {shown.map((r) => (
          <li key={r.matchId} className={friendlyCard}>
            <Link
              to="/pro-terminal/integridade/$matchId"
              params={{ matchId: r.matchId }}
              className="block space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">
                  {r.teamA} x {r.teamB}
                </p>
                <VerdictBadge verdict={r.verdict} score={r.score} />
              </div>
              <p className="text-xs text-muted-foreground">
                {terminalDate(iso(r.kickoffMs), timezone)} · {STAGE_LABEL[r.stage]} ·{" "}
                {r.tournament ?? "torneio ?"}
                {r.tier ? ` · tier ${r.tier.toUpperCase()}` : ""} · {usd(r.totalUsd)} registrados
              </p>
              {r.focus && (
                <p className="text-sm">
                  Dinheiro apontando para <strong>{r.focus === "A" ? r.teamA : r.teamB}</strong>
                </p>
              )}
              {r.topSignals.length > 0 && (
                <p className="text-sm text-muted-foreground">{r.topSignals.join(" · ")}</p>
              )}
              {r.entry && <EntryLine entry={r.entry} timezone={timezone} />}
            </Link>
          </li>
        ))}
      </ul>
      <MonitorValidation />
    </div>
  );
}

type Step = { seq: number; asOf: number; stage: IntegrityUpdate["stage"]; score: number; verdict: Verdict; newUsd: number | null; sections: IntegrityUpdate["sections"]; recorded: boolean };

function ScoreChart({ timeline }: { timeline: Step[] }) {
  if (timeline.length < 2) return null;
  const W = 600,
    Hh = 120;
  const first = timeline[0]!,
    final = timeline[timeline.length - 1]!;
  const t0 = first.asOf,
    t1 = final.asOf || t0 + 1;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (s: number) => Hh - (s / 100) * Hh;
  const d = timeline
    .map((u, i) => (i ? "L" : "M") + x(u.asOf).toFixed(1) + "," + y(u.score).toFixed(1))
    .join(" ");
  return (
    <figure className={friendlySubcard}>
      <figcaption className="mb-2 text-sm font-semibold">
        Índice de suspeita ao longo do tempo
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${Hh}`}
        className="h-28 w-full"
        role="img"
        aria-label={`Índice foi de ${first.score} a ${final.score}`}
      >
        {[20, 45, 70].map((b) => (
          <line
            key={b}
            x1={0}
            x2={W}
            y1={y(b)}
            y2={y(b)}
            stroke="currentColor"
            strokeOpacity={0.15}
            strokeDasharray="4 4"
          />
        ))}
        <path d={d} fill="none" stroke="hsl(var(--primary))" strokeWidth={2.5} />
      </svg>
      <p className="text-xs text-muted-foreground">
        Linhas: 20 (moderada), 45 (alta) e 70 (extremamente alta).
      </p>
    </figure>
  );
}

function StageBars({
  stages,
  teamA,
  teamB,
}: {
  stages: StageSummary[];
  teamA: string;
  teamB: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {stages.map((s) => {
        const tot = s.directional.A + s.directional.B;
        const a = tot ? s.directional.A / tot : 0.5;
        return (
          <div key={s.stage} className={friendlySubcard}>
            <p className="text-sm font-semibold capitalize">{STAGE_LABEL[s.stage]}</p>
            <p className="text-xs text-muted-foreground">
              {usd(s.volumeUsd)} · {s.trades} operações · {s.wallets} wallets · {usd(s.ratePerHour)}
              /h
            </p>
            <div
              className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-muted"
              aria-hidden="true"
            >
              <div className="bg-sky-500" style={{ width: pct(a) }} />
              <div className="bg-rose-500" style={{ width: pct(1 - a) }} />
            </div>
            <p className="mt-1 text-xs">
              {teamA} {tot ? pct(a) : "—"} · {teamB} {tot ? pct(1 - a) : "—"}
            </p>
            {s.byMarket.slice(0, 4).map((m) => (
              <p key={m.conditionId} className="text-xs text-muted-foreground">
                {m.label}: {usd(m.volumeUsd)} ({teamA} {usd(m.directional.A)} · {teamB}{" "}
                {usd(m.directional.B)})
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Section({
  title,
  facts,
  interpretation,
}: {
  title: string;
  facts: string[];
  interpretation: string[];
}) {
  if (!facts.length && !interpretation.length) return null;
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-bold">{title}</h4>
      {facts.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {facts.map((f, i) => (
            <li key={i}>
              <span className="mr-1 rounded bg-muted px-1 text-[10px] font-bold uppercase text-muted-foreground">
                fato
              </span>
              {f}
            </li>
          ))}
        </ul>
      )}
      {interpretation.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
          {interpretation.map((f, i) => (
            <li key={i}>
              <span className="mr-1 rounded bg-primary/10 px-1 text-[10px] font-bold uppercase text-primary">
                leitura
              </span>
              {f}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function IntegrityReportView({ matchId }: { matchId: string }) {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getIntegrityReport);
  const q = useQuery({
    queryKey: ["integrity", "report", matchId],
    queryFn: () => read({ data: { matchId } }),
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { persist: false },
  });
  const [all, setAll] = useState(false);
  const data = q.data;
  const tl: Step[] = data?.steps ?? [];
  const last = data ? { stage: data.current.stage, analysis: data.current } : undefined;
  const shown = all ? [...tl].reverse() : [...tl].reverse().slice(0, 6);
  return (
    <div className="space-y-5">
      <TerminalState
        loading={q.isLoading}
        error={q.isError}
        empty={!q.isLoading && !q.isError && !data}
        noun="o relatório"
      />
      {data && last && (
        <>
          <TerminalPageIntro
            eyebrow="Monitor de integridade"
            title={`${data.match.teamA} x ${data.match.teamB}`}
            description={`${terminalDate(iso(data.match.kickoffMs), timezone)} · ${data.match.tournament ?? ""} · etapa atual: ${STAGE_LABEL[last.stage]}`}
            icon={ShieldAlert}
            actions={<VerdictBadge verdict={last.analysis.verdict} score={last.analysis.score} />}
          >
            <p className="text-xs text-muted-foreground">{DISCLAIMER}</p>
          </TerminalPageIntro>
          {data.gaps.length > 0 && (
            <div className={friendlySubcard} role="note">
              <p className="text-sm font-semibold">Limites dos dados</p>
              <ul className="list-disc pl-5 text-sm text-muted-foreground">
                {data.gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          {data.entry && (
            <div className={friendlySubcard}>
              <EntryLine entry={data.entry} timezone={timezone} />
              <p className="mt-1 text-xs text-muted-foreground">{data.entryRecorded ? "Entrada gravada no momento (registro imutável)." : "Entrada recalculada sobre os dados guardados: não foi gravada no momento, então não entra na leitura do teste."}</p>
            </div>
          )}
          <section className={friendlyCard} aria-label="Por que este jogo merece atenção">
            <h2 className="text-lg font-bold">Por que este jogo merece atenção?</h2>
            {(() => {
              const up = last.analysis.signals.filter((s) => s.contribution > 0).sort((a, b) => b.contribution - a.contribution).slice(0, 3);
              const down = last.analysis.signals.filter((s) => s.contribution < 0).slice(0, 2);
              if (!up.length) return <p className="mt-1 text-sm text-muted-foreground">Nada fora do comum até agora: o dinheiro observado se comporta como em partidas normais. {down.map((s) => s.interpretation).join(" ")}</p>;
              return (
                <ol className="mt-2 space-y-2">
                  {up.map((s, i) => (
                    <li key={s.key} className="flex gap-3 text-sm">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold">{i + 1}</span>
                      <span><b>{s.label}.</b> <span className="text-muted-foreground">{s.interpretation}</span></span>
                    </li>
                  ))}
                  {down.length > 0 && <li className="text-sm text-muted-foreground">O que pesa contra a suspeita: {down.map((s) => s.label.toLowerCase()).join("; ")}.</li>}
                </ol>
              );
            })()}
          </section>
          <MatchBettorsPanel matchId={data.match.matchId} />
          <section className={friendlyCard} aria-label="Fluxo do dinheiro">
            <h2 className="mb-3 text-lg font-bold">Para onde foi o dinheiro</h2>
            <MoneyFlowStory matchId={data.match.matchId} />
          </section>
          <ScoreChart timeline={tl} />
          <StageBars
            stages={last.analysis.stages}
            teamA={data.match.teamA}
            teamB={data.match.teamB}
          />
          <section className={friendlyCard} aria-label="Sinais atuais">
            <h2 className="font-bold">Sinais considerando todo o histórico</h2>
            {last.analysis.signals.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhum sinal relevante até agora.</p>
            )}
            <ul className="mt-2 space-y-2">
              {last.analysis.signals.map((s) => (
                <li key={s.key + s.facts[0]} className="text-sm">
                  <p className="font-semibold">
                    {s.contribution < 0 ? "↓ " : "↑ "}
                    {s.label}{" "}
                    <span className="text-muted-foreground">· força {pct(s.strength)}</span>
                  </p>
                  {s.facts.map((f, i) => (
                    <p key={i} className="text-muted-foreground">
                      {f}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
          {last.analysis.walletEvents.length > 0 && (
            <section className={friendlyCard} aria-label="Wallets grandes">
              <h2 className="font-bold">Wallets grandes (≥ {usd(1000)} no jogo)</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {[...last.analysis.walletEvents]
                  .reverse()
                  .slice(0, 25)
                  .map((e) => (
                    <li key={e.tradeId}>
                      {terminalDate(iso(e.ts), timezone)} ·{" "}
                      <Link
                        to="/pro-terminal/wallets/$address"
                        params={{ address: e.wallet }}
                        className="font-mono text-primary hover:underline"
                      >
                        {shortWallet(e.wallet)}
                      </Link>{" "}
                      · {e.kind.replace(/_/g, " ")} ·{" "}
                      {e.side ? (e.side === "A" ? data.match.teamA : data.match.teamB) : "?"} ·{" "}
                      {usd(e.usd)} · {e.marketLabel} ({STAGE_LABEL[e.stage]})
                      {e.txHash && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="text-muted-foreground hover:underline"
                            href={`https://polygonscan.com/tx/${e.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            tx
                          </a>
                        </>
                      )}
                    </li>
                  ))}
              </ul>
            </section>
          )}
          <section className="space-y-3" aria-label="Relatório passo a passo">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Relatório passo a passo</h2>
              {tl.length > 6 && (
                <button
                  type="button"
                  className="text-sm font-semibold text-primary hover:underline"
                  onClick={() => setAll((v) => !v)}
                >
                  {all ? "Mostrar só as últimas" : `Mostrar as ${tl.length} verificações`}
                </button>
              )}
            </div>
            {shown.map((u) => (
              <article key={u.seq} className={friendlyCard}>
                <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">
                    #{u.seq} · {terminalDate(iso(u.asOf), timezone)} · {STAGE_LABEL[u.stage]}
                    {u.newUsd != null && u.newUsd > 0 ? ` · +${usd(u.newUsd)}` : ""}
                    <span className={"ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase " + (u.recorded ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300")}>
                      {u.recorded ? "gravado no momento" : "reconstrução retrospectiva"}
                    </span>
                  </p>
                  <VerdictBadge verdict={u.verdict} score={u.score} />
                </header>
                <div className="space-y-3">
                  <Section {...u.sections.situacao} />
                  <Section {...u.sections.movimentacao} />
                  <Section {...u.sections.interpretacao} />
                  <Section {...u.sections.impacto} />
                  <Section {...u.sections.conclusao} />
                </div>
              </article>
            ))}
          </section>
          <AnomalyLab a={last.analysis} />
          <OrderTicketPanel matchId={data.match.matchId} />
        </>
      )}
      {data && !last && (
        <TerminalEmpty title="Sem dados ainda">
          Nenhuma operação coletada para os mercados desta partida.
        </TerminalEmpty>
      )}
    </div>
  );
}
