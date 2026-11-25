import { useBotChatTarget } from "@/lib/bot-chat-target";
import { useState } from "react";
import { WalletChip } from "@/components/wallet-chip";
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
import { LiveTradesFeed } from "./live-trades-feed";
import { FixersLiveLog } from "./fixers-live-log";
import { FixValidationPanel } from "./fix-validation-panel";
import { MatchMarketsPanel } from "./match-markets-panel";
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
import { FIX_LEVEL_LABEL, type FixLevel } from "@/lib/engine/fix-score";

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

const BOARD_RING: Record<Verdict, string> = { baixa: "#34d399", moderada: "#fbbf24", alta: "#fb923c", extremamente_alta: "#ff1f3d" };
const BOARD_GLOW: Record<Verdict, string> = {
  baixa: "border-border/60",
  moderada: "border-amber-500/40",
  alta: "border-orange-500/60 shadow-[0_0_40px_-18px_rgba(251,146,60,0.9)]",
  extremamente_alta: "border-red-500/70 shadow-[0_0_50px_-16px_rgba(255,31,61,1)]",
};

const FIX_RING: Record<FixLevel, string> = { normal: "#22c55e", atencao: "#eab308", suspeita: "#f97316", alta: "#ef4444" };
function BigRing({ score, color }: { score: number; color: string }) {
  const size = 64, r = 27, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title="Índice de fix 0-100 (indício, não prova)">
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={32} cy={32} r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={5} />
        <circle cx={32} cy={32} r={r} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, score) / 100)} />
      </svg>
      <span className="absolute text-lg font-black tabular-nums">{score}</span>
    </span>
  );
}

export function IntegrityBoardView() {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({
    queryKey: ["integrity", "board"],
    queryFn: () => read(),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const rows = q.data?.rows ?? [];
  const [only, setOnly] = useState<"alert" | "all">("all");
  // One index everywhere (owner 2026-11-24): this page reads the fix index, most suspicious first.
  const fixOf = (r: (typeof rows)[number]) => r.fix?.score ?? 0;
  const sorted = [...rows].sort((a, b) => fixOf(b) - fixOf(a));
  const shown = (only === "alert" ? sorted.filter((r) => fixOf(r) >= 40) : sorted);
  const high = rows.filter((r) => fixOf(r) >= 40).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black"><Siren className="size-6 text-red-400" aria-hidden="true" /> Resultados</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">O índice de fix acerta? Primeiro o placar do índice e da simulação; depois cada partida, da mais suspeita para a menos. É indício, não prova.</p>
        </div>
        <div className="flex gap-2" role="group" aria-label="Filtro">
          {([["all", `Todas (${rows.length})`], ["alert", `Só Suspeita ou mais (${high})`]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setOnly(k)} aria-pressed={only === k}
              className={"min-h-10 rounded-full border px-4 text-sm font-bold " + (only === k ? (k === "alert" ? "border-red-500/70 bg-red-500/15 text-red-100" : "border-primary bg-primary/15") : "border-border text-muted-foreground")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <FixValidationPanel />
      <h2 className="text-lg font-black">Partidas analisadas</h2>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="o monitor" />
      {!q.isLoading && !q.isError && !shown.length && (
        <TerminalEmpty title="Nenhuma partida nesta lista">O monitor lê só partidas com mercado da Polymarket ligado e operações coletadas.</TerminalEmpty>
      )}
      <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {shown.map((r) => {
          const d = r.directional ?? { A: 0, B: 0 };
          const t = d.A + d.B;
          const share = t > 0 ? Math.round((Math.max(d.A, d.B) / t) * 100) : null;
          const focusName = r.focus ? (r.focus === "A" ? r.teamA : r.teamB) : null;
          return (
            <li key={r.matchId}>
              <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: r.matchId }}
                className={"group block h-full rounded-2xl border bg-card/70 p-4 transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " + BOARD_GLOW[r.verdict as Verdict]}>
                <div className="flex items-start gap-3">
                  <BigRing score={fixOf(r)} color={FIX_RING[r.fix?.level ?? "normal"]} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {r.status === "live" ? <span className="inline-flex items-center gap-1 text-red-300"><span className="size-1.5 animate-pulse rounded-full bg-red-400" />ao vivo</span>
                        : <span>{terminalDate(iso(r.kickoffMs), timezone)}</span>}
                    </p>
                    <p className="mt-0.5 text-lg font-black leading-tight">{r.teamA} <span className="text-muted-foreground">x</span> {r.teamB}</p>
                    <p className="mt-0.5 text-xs font-bold" style={{ color: FIX_RING[r.fix?.level ?? "normal"] }}>{FIX_LEVEL_LABEL[r.fix?.level ?? "normal"]}{r.status === "finished" && r.winner ? ` · ${r.winner === "A" ? r.teamA : r.teamB} venceu` : ""}</p>
                  </div>
                </div>
                {focusName && (
                  <div className="mt-3 rounded-xl bg-white/[0.04] p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Dinheiro foi para</p>
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xl font-black">{focusName}</span>
                      {share != null && <span className="font-mono text-lg font-bold">{share}%</span>}
                    </p>
                    {t > 0 && (
                      <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div className="bg-team-a" style={{ width: `${(d.A / t) * 100}%` }} />
                        <div className="bg-team-b" style={{ width: `${(d.B / t) * 100}%` }} />
                      </div>
                    )}
                  </div>
                )}
                {(r.fix?.reasons.length ?? 0) > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                    {r.fix!.reasons.slice(0, 2).map((x) => <li key={x.key} className="line-clamp-2">+{x.points} {x.text}</li>)}
                  </ul>
                )}
                <p className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{usd(r.totalUsd)} observados · {r.wallets ?? 0} carteiras{(r.suspicious ?? 0) > 0 ? <b className="text-red-300"> · {r.suspicious} suspeita(s)</b> : null}</span>
                  <span className="font-semibold text-foreground group-hover:underline">Abrir →</span>
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
      <details className="rounded-2xl border border-border/60 bg-card/40 p-4">
        <summary className="cursor-pointer text-sm font-bold">O monitor funciona? (entradas simuladas e validação)</summary>
        <p className="mt-2 text-xs text-muted-foreground">{DISCLAIMER} Regra simulada {PAPER_RULE.version}: {usd(PAPER_RULE.stakeUsd)} no lado do dinheiro quando o índice passa de {PAPER_RULE.minScore}; lida só com 150 entradas.</p>
        <div className="mt-3"><MonitorValidation /></div>
      </details>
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
  // Live chat of the bot lives in Fixers only (owner 2026-11-25).
  useBotChatTarget(matchId);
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
          {data.match.status === "live" && <FixersLiveLog matchId={data.match.matchId} teamA={data.match.teamA} teamB={data.match.teamB} timezone={timezone} />}
          <MatchMarketsPanel matchId={data.match.matchId} />
          <LiveTradesFeed matchId={data.match.matchId} max={40} />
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
                      <WalletChip address={e.wallet} />{" "}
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
