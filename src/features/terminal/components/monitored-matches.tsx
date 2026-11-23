import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, Radio, Search, ShieldAlert } from "lucide-react";
import { getIntegrityBoard } from "@/lib/integrity-monitor.functions";
import { VERDICT_LABEL, type Verdict } from "@/lib/engine/match-integrity";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalEmpty, TerminalPageIntro } from "./terminal-friendly";
import { TerminalState, terminalDate } from "./terminal-shared";
import { SideBar } from "./money-flow-story";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const TONE: Record<Verdict, string> = {
  baixa: "border-emerald-500/40 text-emerald-300",
  moderada: "border-amber-500/40 text-amber-300",
  alta: "border-orange-500/50 text-orange-300",
  extremamente_alta: "border-red-500/60 text-red-300",
};
type Filter = "all" | "live" | "upcoming" | "finished";
const STATUS: Record<string, string> = { live: "Ao vivo", upcoming: "Próxima", finished: "Encerrada" };

/** Partidas com mercado: compact list, one line per match, one click to flow or report. */
export function MonitoredMatchesList() {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({ queryKey: ["integrity", "board"], queryFn: () => read(), staleTime: 60_000, refetchInterval: 120_000, meta: { persist: false } });
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const rows = (q.data?.rows ?? [])
    .filter((r) => filter === "all" || (filter === "upcoming" ? !["live", "finished"].includes(r.status) : r.status === filter))
    .filter((r) => !text.trim() || norm(`${r.teamA} ${r.teamB} ${r.tournament ?? ""}`).includes(norm(text.trim())))
    .sort((a, b) => (a.status === "live" ? 0 : 1) - (b.status === "live" ? 0 : 1) || b.score - a.score || b.totalUsd - a.totalUsd);
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Partidas" title="Partidas com mercado na Polymarket" icon={Activity}
        description="Só jogos com mercado comprovadamente ligado à partida. Ao vivo primeiro, depois as de maior suspeita." />
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar equipe ou campeonato" aria-label="Buscar equipe ou campeonato"
            className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm" />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Situação">
          {([["all", "Todas"], ["live", "Ao vivo"], ["upcoming", "Próximas"], ["finished", "Encerradas"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={"min-h-10 rounded-full border px-3 text-sm " + (filter === k ? "border-primary/60 bg-primary/15" : "border-border")}>{l}</button>
          ))}
        </div>
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="as partidas" />
      {q.data && !rows.length && <TerminalEmpty title="Nenhuma partida neste filtro">Mude o filtro ou a busca.</TerminalEmpty>}
      <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/60 bg-card/60">
        {rows.map((r) => {
          const d = r.directional ?? { A: 0, B: 0 };
          return (
            <li key={r.matchId} className="grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_17rem] md:items-center">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {r.status === "live"
                    ? <span className="inline-flex items-center gap-1 font-bold text-red-300"><Radio className="size-3" aria-hidden="true" />ao vivo</span>
                    : <span>{STATUS[r.status] ?? "Próxima"} · {terminalDate(new Date(r.kickoffMs).toISOString(), timezone)}</span>}
                  <span className="min-w-0 truncate">{r.tournament ?? ""}</span>
                </p>
                <Link to="/partidas/$matchId" params={{ matchId: r.matchId }} className="block truncate font-semibold hover:underline">{r.teamA} x {r.teamB}</Link>
                <p className="text-xs text-muted-foreground">{r.markets} mercado(s) verificado(s)</p>
              </div>
              <div className="min-w-0">
                <p className="mb-1 text-xs text-muted-foreground">{r.totalUsd > 0 ? `${usd(r.totalUsd)} observados` : "sem operações observadas"}</p>
                {r.totalUsd > 0 && <SideBar split={{ A: d.A, B: d.B, total: d.A + d.B, leader: null, leaderShare: null }} teamA={r.teamA} teamB={r.teamB} compact />}
              </div>
              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                <span className={"rounded-full border px-2 py-0.5 text-xs font-bold " + TONE[r.verdict as Verdict]} title="Índice de suspeita (0-100), não é prova">{r.score} · {VERDICT_LABEL[r.verdict as Verdict]}</span>
                <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: r.matchId }}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground">
                  <ShieldAlert className="size-4" aria-hidden="true" /> Analisar
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Mostra até 40 partidas vinculadas. Dinheiro = operações observadas pelo 7x (amostra), não o volume total.</p>
    </div>
  );
}
