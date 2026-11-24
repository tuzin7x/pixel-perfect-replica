import { useEffect, useMemo, useRef, useState } from "react";
import { relativeTime } from "@/lib/relative-time";
import { WalletChip } from "@/components/wallet-chip";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Check, ExternalLink, FileText, Maximize2, Minimize2, Minus, Radio, Search, Siren, Users } from "lucide-react";
import { getIntegrityBoard, getMatchDecision } from "@/lib/integrity-monitor.functions";
import { getAlerts } from "@/lib/alerts.functions";
import { STAGE_LABEL, type Verdict } from "@/lib/engine/match-integrity";
import { moneyRead, type MoneyRead } from "@/lib/engine/money-read";
import { FIX_LEVEL_LABEL, type FixLevel } from "@/lib/engine/fix-score";
import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { MatchLiveStatus } from "@/components/match-live-status";
import { LiveTradesFeed } from "./live-trades-feed";
import { MatchMarketsPanel } from "./match-markets-panel";
import { FinalReportCard } from "./final-report-card";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalState, terminalDate } from "./terminal-shared";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
/** A game that just ended stays on the open list, marked "ACABOU", for 90 min. */
const JUST_ENDED_MS = 90 * 60_000;
const ago = (ms: number, now: number) => { const m = Math.max(0, Math.round((now - ms) / 60_000)); return m < 1 ? "agora" : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
type Row = NonNullable<Awaited<ReturnType<typeof getIntegrityBoard>>>["rows"][number];
type Filter = "all" | "live" | "upcoming" | "finished" | "susp";

const RING: Record<Verdict, string> = { baixa: "#34d399", moderada: "#fbbf24", alta: "#fb923c", extremamente_alta: "#ff1f3d" };
const READ_TONE: Record<MoneyRead["strength"], string> = {
  forte: "border-emerald-500/60 bg-emerald-500/[0.06]",
  moderada: "border-amber-500/50 bg-amber-500/[0.05]",
  fraca: "border-zinc-500/40 bg-zinc-500/[0.04]",
  dividido: "border-zinc-500/40 bg-zinc-500/[0.04]",
  sem_dados: "border-border/60 bg-card/40",
};
const READ_LABEL: Record<MoneyRead["strength"], string> = { forte: "forte", moderada: "moderada", fraca: "fraca", dividido: "dividido", sem_dados: "sem dados" };
const TAG: Record<string, string> = { reincidente: "reincidente", marcada: "marcada", nova: "nova", grande: "grande", contra_o_fluxo: "contra o fluxo", saiu_antes_do_jogo: "saiu antes", trocou_de_lado: "trocou de lado" };

function relative(ms: number, now: number) {
  const m = Math.round((ms - now) / 60_000);
  if (m < -30) return "atrasada";
  if (m <= 0) return "começando";
  if (m < 60) return `em ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `em ${h}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `em ${Math.floor(h / 24)} d`;
}

type Fix = { score: number; level: FixLevel; reasons: { key: string; points: number; text: string }[] };
const FIX_COLOR: Record<FixLevel, string> = { normal: "#22c55e", atencao: "#eab308", suspeita: "#f97316", alta: "#ef4444" };
const FIX_TEXT: Record<FixLevel, string> = { normal: "text-emerald-300", atencao: "text-yellow-300", suspeita: "text-orange-300", alta: "text-red-300" };
/** Fix index v2 ring (0-100) coloured by level (owner 2026-11-23). */
function FixRing({ fix, size = 40 }: { fix: Fix | undefined; size?: number }) {
  const score = fix?.score ?? 0, level: FixLevel = fix?.level ?? "normal";
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title={`Índice de fix ${score}/100 · ${FIX_LEVEL_LABEL[level]} (indício, não prova)`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={FIX_COLOR[level]} strokeWidth={3} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, score) / 100)} strokeLinecap="round" />
      </svg>
      <span className={"absolute font-mono text-xs font-black tabular-nums " + FIX_TEXT[level]}>{score}</span>
    </span>
  );
}

function ScoreRing({ score, verdict, size = 40 }: { score: number; verdict: Verdict; size?: number }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title={`Índice de suspeita ${score}/100 (não é prova)`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={RING[verdict]} strokeWidth={3} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, score) / 100)} strokeLinecap="round" />
      </svg>
      <span className="absolute font-mono text-xs font-bold tabular-nums">{score}</span>
    </span>
  );
}

function MiniBar({ A, B }: { A: number; B: number }) {
  const t = A + B;
  if (!(t > 0)) return <div className="h-1.5 rounded-full bg-muted" />;
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div className="bg-team-a" style={{ width: `${(A / t) * 100}%` }} />
      <div className="bg-team-b" style={{ width: `${(B / t) * 100}%` }} />
    </div>
  );
}

/** Fixers › Ao vivo (owner 2026-11-23): list · decision card · notices, in one screen. */
export function FixersGamesView() {
  const { timezone } = useTerminalPreferences();
  // Full screen without the notices column (owner 2026-11-23); Esc or the button leaves it.
  const deskRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFocus(false); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFocus = () => {
    if (focus) { setFocus(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); return; }
    setFocus(true);
    void deskRef.current?.requestFullscreen?.().catch(() => {});
  };
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({ queryKey: ["integrity", "board"], queryFn: () => read(), staleTime: 15_000, refetchInterval: 30_000 });
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const client = useQueryClient();
  const decide = useServerFn(getMatchDecision);
  // Hovering a game loads its card ahead of the click.
  const prefetch = (id: string) => void client.prefetchQuery({ queryKey: ["integrity", "decision", id], queryFn: () => decide({ data: { matchId: id } }), staleTime: 10_000 });
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const now = Date.now();
  // A series that ends shows as "ACABOU" for 90 min instead of vanishing (owner 2026-11-24); the official Sports
  // channel ends it on screen the moment it publishes the end (usePolymarketEnded), before the 20 s board refresh.
  const pmEnded = usePolymarketEnded(true);
  const all: Row[] = (q.data?.rows ?? []).map((r) => {
    const e = r.status === "live" ? pmEnded[r.matchId] : undefined;
    return e ? { ...r, status: "finished", endedBy: e.stale ? "travado" : "polymarket", endedAtMs: e.at ?? now } as Row : r;
  });
  const justEnded = (r: Row) => r.status === "finished" && r.endedBy !== "travado" && r.endedAtMs != null && now - r.endedAtMs < JUST_ENDED_MS;
  const rank = (r: Row) => (r.status === "live" ? 0 : justEnded(r) ? 1 : r.status === "finished" ? 3 : 2);
  const rows = all
    .filter((r) => !text.trim() || norm(`${r.teamA} ${r.teamB} ${r.tournament ?? ""}`).includes(norm(text.trim())))
    .filter((r) => filter === "all" ? r.status !== "finished" || justEnded(r) : filter === "susp" ? (r.suspicious ?? 0) > 0 || (r.fix?.score ?? 0) >= 40 : filter === "upcoming" ? r.status !== "live" && r.status !== "finished" : r.status === filter)
    .sort((a, b) => rank(a) - rank(b) || (a.status === "live" ? (b.fix?.score ?? 0) - (a.fix?.score ?? 0) : rank(a) === 1 ? (b.endedAtMs ?? 0) - (a.endedAtMs ?? 0) : rank(a) === 3 ? b.kickoffMs - a.kickoffMs : a.kickoffMs - b.kickoffMs));
  const selected = (picked && all.find((r) => r.matchId === picked)) || rows[0] || null;
  const live = all.filter((r) => r.status === "live").length;
  const endedNow = all.filter(justEnded).length;
  const upcoming = all.filter((r) => r.status !== "live" && r.status !== "finished").length;
  const susp = all.filter((r) => r.status !== "finished").reduce((s, r) => s + (r.suspicious ?? 0), 0);
  return (
    <div ref={deskRef} className={"space-y-3 " + (focus ? "overflow-y-auto bg-background p-4" : "")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="flex items-center gap-2 text-xl font-black"><Radio className="size-5 text-red-400" aria-hidden="true" /> Ao vivo</h1>
        <button type="button" onClick={toggleFocus} aria-pressed={focus}
          className="order-last ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted sm:order-none">
          {focus ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
          {focus ? "Sair da tela cheia" : "Tela cheia"}
        </button>
        <div className="flex flex-wrap gap-2 font-mono text-xs">
          <span className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-red-200"><b>{live}</b> ao vivo</span>
          {endedNow > 0 && <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-emerald-200"><b>{endedNow}</b> acabaram agora</span>}
          <span className="rounded-md border border-border px-2 py-1"><b>{upcoming}</b> próximos</span>
          <span className={"rounded-md border px-2 py-1 " + (susp ? "border-red-500/40 text-red-200" : "border-border")}><b>{susp}</b> carteiras suspeitas</span>
        </div>
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="os jogos" />
      {q.data && (
        <div className={"grid grid-cols-1 gap-3 " + (focus ? "xl:grid-cols-[22rem_minmax(0,1fr)]" : "xl:grid-cols-[22rem_minmax(0,1fr)_20rem]")}>
          <aside className="order-2 min-w-0 space-y-2 xl:order-1" aria-label="Jogos">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar equipe ou campeonato" aria-label="Buscar equipe ou campeonato"
                className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm" />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtro">
              {([["all", "Abertos"], ["live", "Ao vivo"], ["upcoming", "Próximos"], ["susp", "Com suspeitas"], ["finished", "Encerrados"]] as const).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                  className={"min-h-8 rounded-md border px-2.5 text-xs font-semibold " + (filter === k ? (k === "susp" || k === "live" ? "border-red-500/60 bg-red-500/15 text-red-100" : "border-primary/60 bg-primary/15") : "border-border text-muted-foreground")}>{l}</button>
              ))}
            </div>
            {!rows.length && <p className="rounded-lg border border-border/60 p-3 text-sm text-muted-foreground">Nenhum jogo neste filtro.</p>}
            <ul className="space-y-1.5 xl:max-h-[calc(100vh-14rem)] xl:overflow-y-auto xl:pr-1">
              {rows.map((r) => {
                const on = selected?.matchId === r.matchId;
                const d = r.directional ?? { A: 0, B: 0 };
                return (
                  <li key={r.matchId}>
                    <button type="button" onClick={() => setPicked(r.matchId)} onMouseEnter={() => prefetch(r.matchId)} onFocus={() => prefetch(r.matchId)} aria-current={on ? "true" : undefined}
                      className={"grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg border p-2.5 text-left transition-colors " +
                        (on ? "border-primary/70 bg-primary/10" : (r.suspicious ?? 0) > 0 ? "border-red-500/40 hover:bg-muted/40" : "border-border/60 hover:bg-muted/40")}>
                      <FixRing fix={r.fix} size={38} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
                          {r.status === "live" ? <span className="inline-flex items-center gap-1 font-bold text-red-300"><span className="size-1.5 animate-pulse rounded-full bg-red-400" />AO VIVO</span>
                            : justEnded(r) ? <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 font-black text-emerald-300">ACABOU{r.winner ? ` · ${r.winner === "A" ? r.teamA : r.teamB} venceu` : ""} · {ago(r.endedAtMs!, now)}</span>
                            : r.status === "finished" ? <span title={(r as any).endedBy === "travado" ? "A fonte oficial ainda não fechou este jogo; 12 h depois do início ele sai da lista ao vivo." : (r as any).endedBy === "polymarket" ? "A Polymarket já encerrou a série; a fonte oficial ainda não fechou." : undefined}>{(r as any).endedBy === "travado" ? "sem atualização" : "encerrado"}</span>
                            : <span className="font-semibold text-foreground">{relative(r.kickoffMs, now)}</span>}
                          <span className="min-w-0 truncate">{r.tournament ?? ""}</span>
                        </span>
                        <span className="block truncate text-sm font-semibold">{r.teamA} <span className="text-muted-foreground">x</span> {r.teamB}</span>
                        <span className="mt-1 block"><MiniBar A={d.A} B={d.B} /></span>
                        <span className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                          <span>{r.totalUsd > 0 ? usd(r.totalUsd) : "sem operações"}</span>
                          <span>{r.wallets ?? 0} carteiras</span>
                          {(r.suspicious ?? 0) > 0 && <span className="font-bold text-red-300">{r.suspicious} suspeita(s)</span>}
                        </span>
                        {r.fix && r.fix.level !== "normal" && (
                          <span className="mt-1 block truncate text-[11px]" title={r.fix.reasons.map((x) => x.text).join("\n")}>
                            <b className={FIX_TEXT[r.fix.level as FixLevel]}>{FIX_LEVEL_LABEL[r.fix.level as FixLevel]}</b>
                            {r.fix.reasons[0] ? <span className="text-muted-foreground"> · {r.fix.reasons[0].text}</span> : null}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
          <main className="order-1 min-w-0 xl:order-2">
            {selected ? <DecisionCard key={selected.matchId} row={selected} timezone={timezone} /> : <p className="rounded-xl border border-border/60 p-6 text-sm text-muted-foreground">Nenhum jogo com mercado ligado agora.</p>}
          </main>
          {!focus && <aside className="order-3 min-w-0" aria-label="Avisos"><NoticesFeed timezone={timezone} /></aside>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Dinheiro = operações observadas pelo 7x (amostra, não o volume total). O índice de 0 a 100 é indício, não prova. A leitura do dinheiro está em teste e não é recomendação de aposta.</p>
    </div>
  );
}

const odd = (p: number) => (p > 0.001 && p < 0.999 ? (1 / p).toFixed(2).replace(".", ",") : "—");
/** Live price from the last observed trade (owner 2026-11-23: odds in real time from the collector). */
function LastTrade({ t, teamA, teamB }: { t: { at: number; pA: number; market: string }; teamA: string; teamB: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const i = window.setInterval(() => tick((n) => n + 1), 5000); return () => window.clearInterval(i); }, []);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-black/20 px-2.5 py-1.5 text-xs">
      <span className="font-bold uppercase tracking-wider text-muted-foreground">Último negócio</span>
      <span><b className="text-team-a">{teamA}</b> <span className="font-mono font-bold">{odd(t.pA)}</span></span>
      <span><b className="text-team-b">{teamB}</b> <span className="font-mono font-bold">{odd(1 - t.pA)}</span></span>
      <span className="ml-auto text-muted-foreground">{relativeTime(t.at)}</span>
    </p>
  );
}

function DecisionCard({ row, timezone }: { row: Row; timezone: string }) {
  const read = useServerFn(getMatchDecision);
  const q = useQuery({ queryKey: ["integrity", "decision", row.matchId], queryFn: () => read({ data: { matchId: row.matchId } }), staleTime: 10_000, refetchInterval: 20_000 });
  const { query: odds } = usePolymarketLiveQuotes();
  const quote = odds.data?.quotes[row.matchId];
  const d = q.data;
  const mr = useMemo(() => d ? moneyRead({
    teamA: d.match.teamA, teamB: d.match.teamB, overall: d.overall, last15: d.last15, priceOpenA: d.priceOpenA, priceNowA: d.priceNowA,
    askA: quote?.team1?.ask ?? null, askB: quote?.team2?.ask ?? null, eloA: d.eloA, suspiciousOn: d.suspiciousOn, score: d.score, live: row.status === "live",
  }) : null, [d, quote?.team1?.ask, quote?.team2?.ask, row.status]);
  const now = Date.now();
  const sideName = mr?.side ? (mr.side === "A" ? row.teamA : row.teamB) : null;
  const leanName = mr?.lean ? (mr.lean === "A" ? row.teamA : row.teamB) : null;
  return (
    <article className="overflow-hidden rounded-xl border border-border/70 bg-card/70">
      <header className="flex flex-wrap items-center gap-3 border-b border-border/60 p-4">
        <FixRing fix={row.fix} size={52} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded bg-muted px-1.5 font-mono font-bold text-foreground">CS2</span>
            {row.tier && <span>tier {row.tier.toUpperCase()}</span>}
            <span>início {terminalDate(new Date(row.kickoffMs).toISOString(), timezone)}</span>
            {d && <span>· {STAGE_LABEL[d.stage]}</span>}
          </p>
          <h2 className="truncate text-lg font-black">{row.teamA} <span className="text-muted-foreground">x</span> {row.teamB}{d?.match.format ? ` (${d.match.format})` : ""}</h2>
          <p className="truncate text-xs text-muted-foreground">{row.tournament ?? ""}</p>
        </div>
        {row.status === "live"
          ? <span className="rounded-lg border border-red-500/60 bg-red-500/10 px-3 py-1.5 text-center font-mono text-sm font-black text-red-300">AO VIVO</span>
          : <span className="rounded-lg border border-border px-3 py-1.5 text-center font-mono text-sm font-bold">{row.status === "finished" ? (row.endedBy === "travado" ? "sem atualização" : "ACABOU") : relative(row.kickoffMs, now)}</span>}
      </header>
      <TerminalState loading={q.isLoading} error={q.isError} empty={!q.isLoading && !q.isError && !d} noun="a análise do jogo" />
      {d && mr && (
        <div className="space-y-3 p-4">
          <section className={"rounded-xl border-2 p-4 " + READ_TONE[mr.strength]} aria-label="Leitura do dinheiro">
            <p className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Leitura do dinheiro · <span className="text-foreground">{READ_LABEL[mr.strength]}</span>
              <span className="rounded border border-amber-500/40 px-1.5 text-[10px] text-amber-300">em teste · não é recomendação</span>
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h3 className="text-2xl font-black">{sideName ?? (leanName ? <>{leanName} <span className="text-base font-semibold text-muted-foreground">(inclinação leve)</span></> : "Sem lado claro")}</h3>
              {mr.oddsNow && <span className="font-mono text-xl font-bold">{mr.oddsNow.toFixed(2).replace(".", ",")}</span>}
              {mr.share != null && <span className="text-sm text-muted-foreground">{Math.round(mr.share * 100)}% do dinheiro</span>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {mr.fairOdds && <span className="rounded-full border border-border px-2 py-0.5">odd justa (Elo) {mr.fairOdds.toFixed(2).replace(".", ",")}</span>}
              {mr.edgePp != null && <span className={"rounded-full border px-2 py-0.5 " + (mr.edgePp >= 0 ? "border-emerald-500/50 text-emerald-300" : "border-red-500/50 text-red-300")}>vantagem {mr.edgePp >= 0 ? "+" : ""}{mr.edgePp.toLocaleString("pt-BR")} pp</span>}
              {d.suspiciousCount > 0 && <span className="rounded-full border border-red-500/50 px-2 py-0.5 text-red-300">{d.suspiciousCount} carteira(s) suspeita(s)</span>}
              {!quote && <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">sem livro de preços agora</span>}
            </div>
            <p className="mt-2 text-sm font-semibold">{mr.headline}.</p>
            {d.lastTrade && <LastTrade t={d.lastTrade} teamA={row.teamA} teamB={row.teamB} />}
          </section>

          <div className="grid grid-cols-1 gap-3 2xl:grid-cols-[minmax(0,1fr)_17rem]">
            <div className="min-w-0 space-y-3">
              {row.status === "finished" && <FinalReportCard matchId={row.matchId} />}
              <FixPanel fix={row.fix} />
              <section className="rounded-xl border border-border/60 p-3" aria-label="Por quê">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Por que esta leitura</h4>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {mr.checks.map((c, i) => (
                    <li key={i} className="flex gap-2">
                      {c.ok === true ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" aria-label="a favor" /> : c.ok === false ? <Minus className="mt-0.5 size-4 shrink-0 text-amber-400" aria-label="contra" /> : <span className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" aria-hidden="true" />}
                      <span>{c.text}</span>
                    </li>
                  ))}
                </ul>
                {d.signals.length > 0 && (
                  <>
                    <h4 className="mt-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Padrões que o 7x viu no dinheiro</h4>
                    <ul className="mt-1.5 space-y-1 text-sm">
                      {d.signals.map((s) => (
                        <li key={s.key} className="flex gap-2"><span className={"mt-0.5 font-mono text-xs font-bold " + (s.up ? "text-red-300" : "text-emerald-300")}>{s.up ? "▲" : "▼"}</span><span><b>{s.label}.</b> <span className="text-muted-foreground">{s.interpretation}</span></span></li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className="rounded-xl border border-border/60 p-3" aria-label="Carteiras">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"><Users className="size-3.5" aria-hidden="true" /> Maiores carteiras ({d.walletCount})</h4>
                  <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: row.matchId }} hash="quem-aposta" className="text-xs font-semibold hover:underline">Ver todas →</Link>
                </div>
                {d.topWallets.length ? (
                  <ul className="mt-2 divide-y divide-border/50 text-sm">
                    {d.topWallets.slice(0, 5).map((w) => (
                      <li key={w.wallet} className={"grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-2 py-1.5 " + (w.suspicious ? "text-red-100" : "")}>
                        <span aria-hidden="true" className={"h-7 rounded " + (w.holding === "A" ? "bg-team-a" : w.holding === "B" ? "bg-team-b" : "bg-zinc-600")} />
                        <span className="min-w-0">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <WalletChip address={w.wallet} label={w.alias} />
                            {w.suspicious && <span className="rounded bg-red-500/20 px-1 text-[10px] font-black text-red-300">SUSPEITA</span>}
                          </span>
                          {/* Where it bet (owner 2026-11-23): which markets and how much on each side. */}
                          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                            {(w.markets ?? []).slice(0, 4).map((m) => <span key={m} className="rounded border border-border px-1">{m}</span>)}
                            {w.toA > 1 && <span><b className="text-team-a">{row.teamA}</b> {usd(w.toA)}</span>}
                            {w.toB > 1 && <span><b className="text-team-b">{row.teamB}</b> {usd(w.toB)}</span>}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block font-mono text-sm font-black">{usd(w.usd)}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">{w.holding ? (w.holding === "A" ? row.teamA : row.teamB) : "saiu"}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-sm text-muted-foreground">Nenhuma carteira observada ainda.</p>}
              </section>
              <MatchMarketsPanel matchId={row.matchId} />
              <LiveTradesFeed matchId={row.matchId} title="Operações ao vivo" max={25} compact />
            </div>

            <div className="min-w-0 space-y-3">
              {row.status === "live" && quote && <MatchLiveStatus quote={quote} team1={row.teamA} team2={row.teamB} tz={timezone} />}
              <section className="rounded-xl border border-border/60 p-3" aria-label="Dinheiro em tempo real">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Dinheiro recente</h4>
                <ul className="mt-2 space-y-2">
                  {d.windows.map((w) => {
                    const t = w.A + w.B, lead = t > 0 ? (w.A >= w.B ? row.teamA : row.teamB) : null;
                    return (
                      <li key={w.minutes}>
                        <p className="flex justify-between text-xs"><span className="text-muted-foreground">últimos {w.minutes} min</span><span className="font-semibold">{lead ? `${lead} ${Math.round((Math.max(w.A, w.B) / t) * 100)}%` : "—"}</span></p>
                        <MiniBar A={w.A} B={w.B} />
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{usd(w.A)} × {usd(w.B)} · {w.fills} operações</p>
                      </li>
                    );
                  })}
                </ul>
              </section>
              {quote?.marketUrl && (
                <a href={quote.marketUrl} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#ff1f3d] px-3 text-sm font-black text-black hover:bg-[#ff4d63]">
                  Abrir na Polymarket <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              )}
              <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: row.matchId }} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-muted">
                <FileText className="size-4" aria-hidden="true" /> Relatório completo
              </Link>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function NoticesFeed({ timezone }: { timezone: string }) {
  const read = useServerFn(getAlerts);
  const q = useQuery({ queryKey: ["alerts"], queryFn: () => read(), staleTime: 30_000, refetchInterval: 60_000, meta: { persist: false } });
  const items = (q.data?.items ?? []).filter((i) => i.kind !== "coleta").slice(0, 25);
  const TONE = { 1: "border-l-red-500", 2: "border-l-amber-500", 3: "border-l-zinc-600" } as const;
  return (
    <section className="rounded-xl border border-border/70 bg-card/70" aria-label="Avisos">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2.5">
        <h2 className="flex items-center gap-1.5 text-sm font-bold"><Bell className="size-4" aria-hidden="true" /> Avisos {q.data ? <span className="rounded bg-red-500/20 px-1.5 font-mono text-xs text-red-200">{q.data.unread}</span> : null}</h2>
        <Link to="/pro-terminal/alertas" className="text-xs font-semibold hover:underline">Todos →</Link>
      </div>
      {q.isLoading && <p className="p-3 text-sm text-muted-foreground">Carregando…</p>}
      {q.data && !items.length && <p className="p-3 text-sm text-muted-foreground">Nenhum aviso agora.</p>}
      <ul className="divide-y divide-border/50 xl:max-h-[calc(100vh-14rem)] xl:overflow-y-auto">
        {items.map((i) => (
          <li key={i.key} className={"border-l-2 px-3 py-2 " + TONE[i.priority] + (i.read ? " opacity-60" : "")}>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {i.kind === "carteira" ? <Siren className="size-3" aria-hidden="true" /> : <Bell className="size-3" aria-hidden="true" />}
              {terminalDate(new Date(i.at).toISOString(), timezone)}
            </p>
            {i.link ? (
              <Link to={i.link.to as never} params={i.link.params as never} className="block text-sm font-semibold leading-snug hover:underline">{i.title}</Link>
            ) : <p className="text-sm font-semibold leading-snug">{i.title}</p>}
            <p className="line-clamp-2 text-xs text-muted-foreground">{i.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Índice de fix v2: score, level and the plain-language reasons (owner 2026-11-23). */
function FixPanel({ fix }: { fix: Fix | undefined }) {
  if (!fix) return null;
  const level = fix.level;
  return (
    <section className={"rounded-xl border-2 p-3 " + (level === "alta" ? "border-red-500/60 bg-red-500/[0.06]" : level === "suspeita" ? "border-orange-500/50 bg-orange-500/[0.05]" : level === "atencao" ? "border-yellow-500/40" : "border-border/60")} aria-label="Índice de fix">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Índice de fix</h4>
        <span className={"font-mono text-lg font-black " + FIX_TEXT[level]}>{fix.score}/100</span>
        <span className={"rounded px-1.5 py-0.5 text-[11px] font-black uppercase " + FIX_TEXT[level]}>{FIX_LEVEL_LABEL[level]}</span>
        <span className="ml-auto rounded border border-amber-500/40 px-1.5 text-[10px] text-amber-300">em teste · indício, não prova</span>
      </div>
      {fix.reasons.length ? (
        <ul className="mt-2 space-y-1.5 text-sm">
          {fix.reasons.map((x) => (
            <li key={x.key} className="flex gap-2"><span className={"shrink-0 font-mono text-xs font-black " + FIX_TEXT[level]}>+{x.points}</span><span>{x.text}</span></li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-muted-foreground">Nenhum dos 12 sinais de fix apareceu nesta partida até agora.</p>}
      <details className="mt-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-semibold">Como o 7x avalia (12 sinais)</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li><b className="text-foreground">Dinheiro no azarão</b>: 60%+ do dinheiro no time que o mercado dava como mais fraco (+20 a +30).</li>
          <li><b className="text-foreground">Aposta grande isolada</b>: uma carteira apostando US$ 2.000+ de uma vez (+15; US$ 5.000+ = +25).</li>
          <li><b className="text-foreground">Carteiras novas apostando alto</b>: contas vistas há menos de 7 dias com US$ 500+ (+10; 3 ou mais = +20).</li>
          <li><b className="text-foreground">Coordenação</b>: 3+ carteiras comprando o mesmo lado em menos de 5 min (+15; 5+ = +25).</li>
          <li><b className="text-foreground">Preço mexendo antes do jogo</b>: 8+ pontos nas 2 horas antes do início, junto com o dinheiro (+10; 15+ = +20).</li>
          <li><b className="text-foreground">Mapa ou handicap combinado</b>: um mapa com 75%+ do dinheiro num lado só (+10).</li>
          <li><b className="text-foreground">Volume fora do normal</b>: 3x o dinheiro normal de um jogo do mesmo nível (+10).</li>
          <li><b className="text-foreground">Várias carteiras trocaram de lado</b>: 3+ carteiras com US$ 100+ que viraram de time (+10; 6+ = +20).</li>
          <li><b className="text-foreground">Carteira elite</b>: carteira com lucro comprovado na Polymarket (US$ 5.000+) entrando com US$ 300+ (+15; 2+ = +25).</li>
          <li><b className="text-foreground">Contas criadas juntas</b>: 3+ contas abertas com menos de 48 h de diferença no mesmo lado (+20; 5+ = +25).</li>
          <li><b className="text-foreground">Aposta contra o placar</b>: US$ 500+ a 15¢ ou menos durante o jogo, num lado que estava perdendo (+15/+20).</li>
          <li><b className="text-foreground">Histórico do time</b>: um dos times já teve partida suspeita no último mês (+10; 2+ = +15).</li>
        </ol>
        <p className="mt-1">0–19 Normal · 20–39 Atenção · 40–59 Suspeita · 60+ Suspeita alta. Negócios de resgate (97¢+) não contam.</p>
      </details>
    </section>
  );
}
