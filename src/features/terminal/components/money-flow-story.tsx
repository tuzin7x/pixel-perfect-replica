import { useState } from "react";
import { WalletChip } from "@/components/wallet-chip";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { LiveTradesFeed } from "./live-trades-feed";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ArrowRight, Wallet } from "lucide-react";
import { getIntegrityBoard, getMoneyFlow } from "@/lib/integrity-monitor.functions";
import { shortWallet } from "@/lib/engine/match-integrity";
import type { MoneyFlow, SideSplit } from "@/lib/engine/money-flow";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalEmpty, TerminalPageIntro, friendlyCard, friendlySubcard } from "./terminal-friendly";
import { TerminalState, terminalDate } from "./terminal-shared";
import { LatencyStrip } from "./latency-strip";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const iso = (ms: number) => new Date(ms).toISOString();

/** Two-colour bar: team A on the left, team B on the right, share of the observed directional money. */
export function SideBar({ split, teamA, teamB, compact = false }: { split: SideSplit; teamA: string; teamB: string; compact?: boolean }) {
  const a = split.total > 0 ? split.A / split.total : 0.5;
  return (
    <div className="min-w-0">
      {!compact && (
        <div className="mb-1 flex justify-between gap-2 text-xs">
          <span className="min-w-0 truncate"><b className="text-team-a">{teamA}</b> {usd(split.A)}</span>
          <span className="min-w-0 truncate text-right">{usd(split.B)} <b className="text-team-b">{teamB}</b></span>
        </div>
      )}
      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="img"
        aria-label={`${teamA} ${Math.round(a * 100)}%, ${teamB} ${Math.round((1 - a) * 100)}%`}>
        {split.total > 0 && <>
          <span className="h-full bg-team-a" style={{ width: `${a * 100}%` }} />
          <span className="h-full bg-team-b" style={{ width: `${(1 - a) * 100}%` }} />
        </>}
      </div>
    </div>
  );
}

const STANCE = {
  acompanhou: "border-emerald-500/40 text-emerald-300",
  contrariou: "border-orange-500/50 text-orange-300",
  dividido: "border-border text-muted-foreground",
} as const;

/** The narrative of one match. Used by Fluxo do dinheiro and by the match report. */
export function MoneyFlowStory({ matchId, flowData }: { matchId: string; flowData?: MoneyFlow }) {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getMoneyFlow);
  const q = useQuery({
    queryKey: ["integrity", "money-flow", matchId], enabled: !flowData,
    queryFn: () => read({ data: { matchId } }), staleTime: 4000, refetchInterval: 15_000, meta: { persist: false },
  });
  const f = flowData ?? q.data?.flow;
  if (!f) return <TerminalState loading={q.isLoading} error={q.isError} empty={!q.isLoading && !q.isError} noun="o fluxo desta partida" />;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-lg font-bold leading-snug">{f.headline}</p>
        {f.lines.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{f.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      </div>
      <SideBar split={f.overall} teamA={f.teamA} teamB={f.teamB} />

      <section aria-label="O que mudou recentemente">
        <h3 className="mb-2 text-sm font-semibold">O que mudou</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {f.windows.map((w) => (
            <div key={w.minutes} className={friendlySubcard}>
              <p className="text-xs text-muted-foreground">Últimos {w.minutes} min</p>
              <p className="font-bold">{w.split.total ? usd(w.split.total) : "nada novo"}</p>
              {w.split.total > 0 && <SideBar split={w.split} teamA={f.teamA} teamB={f.teamB} compact />}
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Por mercado">
        <h3 className="mb-2 text-sm font-semibold">Onde entrou: série e mapas</h3>
        {f.markets.length ? (
          <ul className="space-y-2">
            {f.markets.map((m) => (
              <li key={m.conditionId} className={friendlySubcard}>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold">{m.label}</span>
                  <span className="text-xs text-muted-foreground">{usd(m.split.total)} · {m.fills} operação(ões){m.lastPriceA != null ? ` · ${f.teamA} a ${Math.round(m.lastPriceA * 100)}¢` : ""}</span>
                </div>
                <SideBar split={m.split} teamA={f.teamA} teamB={f.teamB} compact />
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Nenhuma operação com lado identificado.</p>}
      </section>

      <section aria-label="Grandes carteiras">
        <h3 className="mb-2 text-sm font-semibold">Grandes carteiras: acompanharam ou foram contra?</h3>
        {f.wallets.length ? (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
            {f.wallets.map((w) => (
              <li key={w.wallet} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <WalletChip address={w.wallet} />
                <span className="min-w-0 text-xs text-muted-foreground">{usd(w.usd)}{w.net ? ` em ${w.net === "A" ? f.teamA : f.teamB}` : " nos dois lados"} · {terminalDate(iso(w.lastTs), timezone)}</span>
                <span className={"rounded-full border px-2 py-0.5 text-xs font-semibold " + STANCE[w.stance]}>{w.stance}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Nenhuma carteira com US$ 1.000 ou mais nesta partida.</p>}
      </section>

      <p className="text-xs text-muted-foreground">
        Valores observados pelo 7x ({f.fills} operações com lado identificado): é uma amostra das operações, não o volume total da Polymarket. Lido em {terminalDate(iso(f.asOf), timezone)}.
      </p>
    </div>
  );
}

/** Fluxo do dinheiro: matches ranked by observed money, with the narrative of the chosen one. */
export function MoneyFlowBoard() {
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({ queryKey: ["integrity", "board"], queryFn: () => read(), staleTime: 15_000, refetchInterval: 30_000 });
  // Live matches only (owner 2026-11-23), minus the ones Polymarket already ended.
  const ended = usePolymarketEnded(true);
  const rows = [...(q.data?.rows ?? [])].filter((r) => r.status === "live" && !ended[r.matchId]).sort((a, b) => b.totalUsd - a.totalUsd);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = rows.find((r) => r.matchId === picked) ?? rows[0];
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Fixers" title="Fluxo do dinheiro" icon={Activity}
        description="Só partidas ao vivo: para qual time e mapa o dinheiro está indo agora, o que mudou nos últimos minutos e cada operação em tempo real." />
      <LatencyStrip screenUpdatedAt={q.dataUpdatedAt || undefined} />
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="as partidas" />
      {q.data && !rows.length && <TerminalEmpty title="Nenhuma partida ao vivo agora">Quando uma partida de CS2 com mercado na Polymarket começar, o fluxo dela aparece aqui em tempo real.</TerminalEmpty>}
      {rows.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <ul className="space-y-2 lg:max-h-[75vh] lg:overflow-y-auto lg:pr-1" aria-label="Partidas por dinheiro observado">
            {rows.map((r) => {
              const d = r.directional ?? { A: 0, B: 0 };
              const total = d.A + d.B;
              const on = selected?.matchId === r.matchId;
              return (
                <li key={r.matchId}>
                  <button type="button" onClick={() => setPicked(r.matchId)} aria-pressed={on}
                    className={"w-full rounded-xl border px-3 py-2 text-left transition " + (on ? "border-primary/70 bg-primary/10" : "border-border/60 hover:border-primary/40")}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate font-semibold">{r.teamA} x {r.teamB}</span>
                      <span className="shrink-0 text-sm">{usd(r.totalUsd)}</span>
                    </div>
                    <div className="mt-1.5"><SideBar split={{ A: d.A, B: d.B, total, leader: null, leaderShare: null }} teamA={r.teamA} teamB={r.teamB} compact /></div>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected && (
            <section className={friendlyCard} aria-label={`Fluxo de ${selected.teamA} x ${selected.teamB}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-black">{selected.teamA} x {selected.teamB}</h2>
                <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: selected.matchId }}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm font-semibold hover:border-primary/50">
                  Relatório de suspeita <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              <MoneyFlowStory matchId={selected.matchId} />
              <div className="mt-4"><LiveTradesFeed matchId={selected.matchId} title="Operações ao vivo desta partida" max={30} compact /></div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
