import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, Gamepad2, Radio, Search, Users } from "lucide-react";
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
type Row = NonNullable<Awaited<ReturnType<typeof getIntegrityBoard>>>["rows"][number];

function relative(ms: number, now: number) {
  const m = Math.round((ms - now) / 60_000);
  if (m < -30) return "horário passou, ainda sem início";
  if (m <= 0) return "começando";
  if (m < 60) return `em ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `em ${h} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `em ${Math.floor(h / 24)} dia(s)`;
}

/** Fixers › Jogos (dona 2026-11-23): live and upcoming matches like the bot's Partidas; click → who is betting. */
export function FixersGamesView() {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({ queryKey: ["integrity", "board"], queryFn: () => read(), staleTime: 30_000, refetchInterval: 60_000, meta: { persist: false } });
  const [text, setText] = useState("");
  const [showFinished, setShowFinished] = useState(false);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const now = Date.now();
  const rows: Row[] = (q.data?.rows ?? []).filter((r) => !text.trim() || norm(`${r.teamA} ${r.teamB} ${r.tournament ?? ""}`).includes(norm(text.trim())));
  const live = rows.filter((r) => r.status === "live").sort((a, b) => b.score - a.score);
  const upcoming = rows.filter((r) => r.status !== "live" && r.status !== "finished").sort((a, b) => a.kickoffMs - b.kickoffMs);
  const finished = rows.filter((r) => r.status === "finished").sort((a, b) => b.kickoffMs - a.kickoffMs);
  const suspTotal = [...live, ...upcoming].reduce((s, r) => s + (r.suspicious ?? 0), 0);
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Fixers" title="Jogos" icon={Gamepad2}
        description="Partidas ao vivo e as próximas com mercado na Polymarket. Toque num jogo para ver quem está apostando, em qual time e quanto.">
        {q.data && (
          <p className="text-sm">
            <b>{live.length}</b> ao vivo · <b>{upcoming.length}</b> próxima(s) ·{" "}
            <b className={suspTotal ? "text-red-300" : ""}>{suspTotal} carteira(s) suspeita(s)</b> nesses jogos
          </p>
        )}
      </TerminalPageIntro>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar equipe ou campeonato" aria-label="Buscar equipe ou campeonato"
          className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm" />
      </label>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="os jogos" />
      {q.data && (
        <>
          <GameGroup title="Ao vivo" rows={live} now={now} timezone={timezone} empty="Nenhum jogo com mercado ao vivo agora." />
          <GameGroup title="Próximos" rows={upcoming} now={now} timezone={timezone} empty="Nenhum jogo com mercado ligado nas próximas horas." />
          {finished.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowFinished(!showFinished)} aria-expanded={showFinished}
                className="min-h-10 text-sm font-semibold text-muted-foreground hover:text-foreground">
                {showFinished ? "Ocultar encerrados" : `Ver encerrados recentes (${finished.length})`}
              </button>
              {showFinished && <GameGroup title="Encerrados" rows={finished} now={now} timezone={timezone} empty="" />}
            </div>
          )}
        </>
      )}
      <p className="text-xs text-muted-foreground">
        Atualiza a cada minuto; a coleta de operações roda a cada 5 min. Dinheiro = operações observadas pelo 7x, não o volume total do mercado.
        Índice de suspeita de 0 a 100: indício, não prova.
      </p>
    </div>
  );
}

function GameGroup({ title, rows, now, timezone, empty }: { title: string; rows: Row[]; now: number; timezone: string; empty: string }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted-foreground">
        {title === "Ao vivo" && <Radio className="size-4 text-red-400" aria-hidden="true" />}
        {title} <span className="font-normal">({rows.length})</span>
      </h2>
      {!rows.length ? (
        empty ? <TerminalEmpty title={empty}>Novos jogos aparecem assim que o mercado é ligado à partida.</TerminalEmpty> : null
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const d = r.directional ?? { A: 0, B: 0 };
            return (
              <li key={r.matchId}>
                <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: r.matchId }} hash="quem-aposta"
                  className={"group grid grid-cols-1 gap-3 rounded-2xl border bg-card/60 p-4 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] md:items-center " + ((r.suspicious ?? 0) > 0 ? "border-red-500/40" : "border-border/60")}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {r.status === "live" ? (
                        <span className="inline-flex items-center gap-1 font-bold text-red-300"><Radio className="size-3" aria-hidden="true" />ao vivo</span>
                      ) : r.status === "finished" ? (
                        <span>encerrado · {terminalDate(new Date(r.kickoffMs).toISOString(), timezone)}</span>
                      ) : (
                        <span>{terminalDate(new Date(r.kickoffMs).toISOString(), timezone)} · <b className="text-foreground">{relative(r.kickoffMs, now)}</b></span>
                      )}
                      {r.tournament && <span className="min-w-0 truncate">{r.tournament}</span>}
                    </p>
                    <p className="truncate text-base font-semibold">{r.teamA} <span className="text-muted-foreground">x</span> {r.teamB}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="mb-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <span>{r.totalUsd > 0 ? `${usd(r.totalUsd)} observados` : "sem operações ainda"}</span>
                      <span className="inline-flex items-center gap-1"><Users className="size-3" aria-hidden="true" />{r.wallets ?? 0} carteira(s)</span>
                    </p>
                    {r.totalUsd > 0 && <SideBar split={{ A: d.A, B: d.B, total: d.A + d.B, leader: null, leaderShare: null }} teamA={r.teamA} teamB={r.teamB} compact />}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {(r.suspicious ?? 0) > 0 && (
                      <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-bold text-red-300">{r.suspicious} suspeita(s)</span>
                    )}
                    <span className={"rounded-full border px-2 py-0.5 text-xs font-bold " + TONE[r.verdict as Verdict]} title="Índice de suspeita (0-100), não é prova">
                      {r.score} · {VERDICT_LABEL[r.verdict as Verdict]}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-sm font-semibold">
                      Quem aposta <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
