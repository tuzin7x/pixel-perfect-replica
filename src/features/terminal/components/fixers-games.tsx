import { FixSteps } from "./fix-steps";
import { PolymarketLink } from "@/components/polymarket-link";
import { MoneySplit } from "./money-split";
import { PlayerFormPanel } from "./player-form-panel";
import { useEffect, useMemo, useRef, useState } from "react";
import { relativeTime } from "@/lib/relative-time";
import { WalletChip } from "@/components/wallet-chip";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Check, ExternalLink, Eye, EyeOff, FileText, Maximize2, Minimize2, Minus, Radio, Search, Siren, Users } from "lucide-react";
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
import { MatchBetPanel } from "@/features/operations/match-bet-panel";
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
const READ_LABEL: Record<MoneyRead["strength"], string> = { forte: "forte", moderada: "moderada", fraca: "fraca", dividido: "dividido", sem_dados: "sem dados" };
const TAG: Record<string, string> = { reincidente: "reincidente", marcada: "marcada", nova: "conta nova", grande: "grande", contra_o_fluxo: "contra o fluxo", saiu_antes_do_jogo: "saiu antes", trocou_de_lado: "trocou de lado" };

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
const FIX_BOX: Record<FixLevel, string> = { normal: "border-border/60", atencao: "border-yellow-500/40", suspeita: "border-orange-500/50 bg-orange-500/[0.05]", alta: "border-red-500/60 bg-red-500/[0.06]" };
const FIX_TEXT: Record<FixLevel, string> = { normal: "text-emerald-300", atencao: "text-yellow-300", suspeita: "text-orange-300", alta: "text-red-300" };
/** Fix index v2 ring (0-100) coloured by level (owner 2026-11-23). */
function FixRing({ fix, size = 40 }: { fix: Fix | undefined; size?: number }) {
  const score = fix?.score ?? 0, level: FixLevel = fix?.level ?? "normal";
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title={`Índice de fix: ${score} pontos · ${FIX_LEVEL_LABEL[level]} (indício, não prova nem probabilidade)`}>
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

/** Money on each side, all markets or one of them (owner 2026-11-24: filter "Mapa 1", "ML"…). */
function MarketMoney({ teamA, teamB, total, byMarket }: { teamA: string; teamB: string; total: { A: number; B: number }; byMarket: { key: string; label: string; A: number; B: number }[] }) {
  const [pick, setPick] = useState("all");
  const cur = pick === "all" ? total : byMarket.find((m) => m.key === pick) ?? total;
  return (
    <div className="mt-3 space-y-2">
      {byMarket.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Mercado do dinheiro">
          {[{ key: "all", label: "Todos" }, ...byMarket].map((m) => (
            <button key={m.key} type="button" aria-pressed={pick === m.key} onClick={() => setPick(m.key)}
              className={"min-h-7 rounded-full border px-2.5 text-[11px] font-semibold " + (pick === m.key ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{m.label}</button>
          ))}
        </div>
      )}
      <MoneySplit teamA={teamA} teamB={teamB} A={cur.A} B={cur.B} />
    </div>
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
  // Hide the notices column (owner 2026-11-24): the game gets the room; remembered in this browser.
  const [noticesHidden, setNoticesHidden] = useState(false);
  useEffect(() => { try { setNoticesHidden(localStorage.getItem("7x-fixers-notices-hidden") === "1"); } catch { /* no storage */ } }, []);
  const toggleNotices = () => setNoticesHidden((v) => { try { localStorage.setItem("7x-fixers-notices-hidden", v ? "0" : "1"); } catch { /* no storage */ } return !v; });
  const showNotices = !focus && !noticesHidden;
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
  // A series that ends leaves the open list at once (owner 2026-11-24: "só os jogos ao vivo"; it goes to Partidas,
  // where its final report opens): the official Sports channel ends it the moment it publishes the end.
  const pmEnded = usePolymarketEnded(true);
  const all: Row[] = (q.data?.rows ?? []).map((r) => {
    const e = r.status === "live" ? pmEnded[r.matchId] : undefined;
    return e ? { ...r, status: "finished", endedBy: e.stale ? "travado" : "polymarket", endedAtMs: e.at ?? now } as Row : r;
  });
  const justEnded = (r: Row) => r.status === "finished" && r.endedBy !== "travado" && r.endedAtMs != null && now - r.endedAtMs < JUST_ENDED_MS;
  // Order (owner 2026-11-24): open games with an alert (Atenção or above) first, then live, then upcoming by time.
  const alert = (r: Row) => r.status !== "finished" && (r.fix?.level ?? "normal") !== "normal";
  const rank = (r: Row) => (alert(r) ? 0 : r.status === "live" ? 1 : justEnded(r) ? 2 : r.status === "finished" ? 4 : 3);
  const rows = all
    .filter((r) => !text.trim() || norm(`${r.teamA} ${r.teamB} ${r.tournament ?? ""}`).includes(norm(text.trim())))
    .filter((r) => filter === "all" ? r.status !== "finished" : filter === "susp" ? (r.suspicious ?? 0) > 0 || (r.fix?.score ?? 0) >= 40 : filter === "upcoming" ? r.status !== "live" && r.status !== "finished" : r.status === filter)
    .sort((a, b) => rank(a) - rank(b) || (rank(a) <= 1 ? (b.fix?.score ?? 0) - (a.fix?.score ?? 0) || a.kickoffMs - b.kickoffMs : rank(a) === 2 ? (b.endedAtMs ?? 0) - (a.endedAtMs ?? 0) : rank(a) === 4 ? b.kickoffMs - a.kickoffMs : a.kickoffMs - b.kickoffMs));
  const selected = (picked && all.find((r) => r.matchId === picked)) || rows[0] || null;
  const live = all.filter((r) => r.status === "live").length;
  const upcoming = all.filter((r) => r.status !== "live" && r.status !== "finished").length;
  const susp = all.filter((r) => r.status !== "finished").reduce((s, r) => s + (r.suspicious ?? 0), 0);
  return (
    <div ref={deskRef} className={"space-y-3 " + (focus ? "overflow-y-auto bg-background p-4" : "")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="flex items-center gap-2 text-xl font-black"><Radio className="size-5 text-red-400" aria-hidden="true" /> Ao vivo</h1>
        {!focus && (
          <button type="button" onClick={toggleNotices} aria-pressed={!noticesHidden}
            className="order-last inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted sm:order-none sm:ml-auto">
            {noticesHidden ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
            {noticesHidden ? "Mostrar avisos" : "Ocultar avisos"}
          </button>
        )}
        <button type="button" onClick={toggleFocus} aria-pressed={focus}
          className={"order-last inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted sm:order-none " + (focus ? "ml-auto" : "")}>
          {focus ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
          {focus ? "Sair da tela cheia" : "Tela cheia"}
        </button>
        <div className="flex flex-wrap gap-2 font-mono text-xs">
          <span className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 text-red-200"><b>{live}</b> ao vivo</span>
          <span className="rounded-md border border-border px-2 py-1"><b>{upcoming}</b> próximos</span>
          <span className={"rounded-md border px-2 py-1 " + (susp ? "border-red-500/40 text-red-200" : "border-border")}><b>{susp}</b> carteiras suspeitas</span>
        </div>
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="os jogos" />
      {q.data && (
        <div className={"grid grid-cols-1 gap-3 " + (showNotices ? "xl:grid-cols-[22rem_minmax(0,1fr)_20rem]" : "xl:grid-cols-[22rem_minmax(0,1fr)]")}>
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
                        <span className="mt-1 block">{d.A + d.B > 0 ? <MoneySplit teamA={r.teamA} teamB={r.teamB} A={d.A} B={d.B} compact /> : <MiniBar A={0} B={0} />}</span>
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
          {showNotices && <aside className="order-3 min-w-0" aria-label="Avisos"><NoticesFeed timezone={timezone} /></aside>}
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
  const [more, setMore] = useState(false);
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
        <PolymarketLink url={quote?.marketUrl} className="min-h-9" />
        {row.status === "live"
          ? <span className="rounded-lg border border-red-500/60 bg-red-500/10 px-3 py-1.5 text-center font-mono text-sm font-black text-red-300">AO VIVO</span>
          : <span className="rounded-lg border border-border px-3 py-1.5 text-center font-mono text-sm font-bold">{row.status === "finished" ? (row.endedBy === "travado" ? "sem atualização" : "ACABOU") : relative(row.kickoffMs, now)}</span>}
      </header>
      <TerminalState loading={q.isLoading} error={q.isError} empty={!q.isLoading && !q.isError && !d} noun="a análise do jogo" />
      {d && mr && (
        <div className="space-y-3 p-4">
          {row.status === "finished" && <FinalReportCard matchId={row.matchId} />}
          {/* Money on each side, people per side and the elite wallets in the game, first (owner 2026-11-26). */}
          <SidesPanel teamA={row.teamA} teamB={row.teamB} money={row.directional ?? { A: 0, B: 0 }} counts={d.sideCounts ?? { A: 0, B: 0 }} />
          <EliteInGame teamA={row.teamA} teamB={row.teamB} rows={d.eliteWallets ?? []} />
          <LiveTradesFeed matchId={row.matchId} title="Quem está comprando agora" max={8} compact />
          {/* One summary per game, HeroFixeds-style (owner 2026-11-24: "muita informação, confuso"): level of the fix
              index, the side of the money, the prices and at most 4 reasons. Everything else is under "Mais detalhes". */}
          <section className={"rounded-xl border-2 p-4 " + FIX_BOX[row.fix?.level ?? "normal"]} aria-label="Resumo do jogo">
            <p className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Resumo do 7x
              <span className="rounded border border-amber-500/40 px-1.5 text-[10px] normal-case text-amber-300">em teste · indício, não prova</span>
            </p>
            <h3 className="mt-1 text-xl font-black sm:text-2xl">
              {row.fix && <span className={FIX_TEXT[row.fix.level]}>{FIX_LEVEL_LABEL[row.fix.level]} · {row.fix.score} pts</span>}
              {row.fix && <span className="text-muted-foreground"> · </span>}
              {sideName || leanName ? <>dinheiro em {sideName ?? leanName}</> : "dinheiro dividido"}
            </h3>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {mr.share != null && <span className="rounded-full border border-border px-2 py-0.5">{Math.round(mr.share * 100)}% do dinheiro</span>}
              {mr.oddsNow && <span className="rounded-full border border-border px-2 py-0.5">odd agora <b className="font-mono">{mr.oddsNow.toFixed(2).replace(".", ",")}</b></span>}
              {mr.fairOdds && <span className="rounded-full border border-border px-2 py-0.5">odd justa {mr.fairOdds.toFixed(2).replace(".", ",")}</span>}
              {d.suspiciousCount > 0 && <span className="rounded-full border border-red-500/50 px-2 py-0.5 text-red-300">{d.suspiciousCount} carteira(s) suspeita(s)</span>}
            </div>
            <MarketMoney teamA={row.teamA} teamB={row.teamB} total={row.directional ?? { A: 0, B: 0 }} byMarket={d?.byMarket ?? []} />
            {row.fix && row.fix.reasons.length > 0 ? (
              <ul className="mt-3 space-y-1.5 text-sm">
                {row.fix.reasons.slice(0, 4).map((x) => (
                  <li key={x.key} className="flex gap-2"><span className={"w-7 shrink-0 font-mono text-xs font-black " + (x.points < 0 ? "text-sky-300" : FIX_TEXT[row.fix!.level])}>{x.points > 0 ? "+" : ""}{x.points}</span><span>{x.text}</span></li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-muted-foreground">Nenhum sinal de fix neste jogo até agora.</p>}
            {row.fix && <FixSteps steps={row.fix.steps} />}
            {d.lastTrade && <LastTrade t={d.lastTrade} teamA={row.teamA} teamB={row.teamB} />}
          </section>

          <div className="grid grid-cols-1 gap-2">
            <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: row.matchId }} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-muted">
              <FileText className="size-4" aria-hidden="true" /> Relatório completo
            </Link>
          </div>

          {row.status !== "finished" && <MatchBetPanel matchId={row.matchId} />}
          <PlayerFormPanel matchId={row.matchId} />
          {row.status === "live" && quote && <MatchLiveStatus quote={quote} team1={row.teamA} team2={row.teamB} tz={timezone} preMatchA={row.fix?.openA ?? null} />}

          {/* Markets, money per side and top entries/holders always visible (owner 2026-11-24). */}
          <MatchMarketsPanel matchId={row.matchId} />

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
                    <span className="flex min-w-0 items-center gap-1.5">
                      <WalletChip address={w.wallet} label={w.alias} />
                      {w.suspicious && <span className="rounded bg-red-500/20 px-1 text-[10px] font-black text-red-300">SUSPEITA</span>}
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


          <details className="rounded-xl border border-border/60" onToggle={(e) => setMore((e.currentTarget as HTMLDetailsElement).open)}>
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Mais detalhes: dinheiro por minuto, sinais e como o 7x avalia</summary>
            {more && (
              <div className="space-y-3 border-t border-border/60 p-3">
                <section aria-label="Dinheiro em tempo real">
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
                <section aria-label="Leitura do dinheiro">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Leitura do dinheiro · {READ_LABEL[mr.strength]}</h4>
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {mr.checks.map((c, i) => (
                      <li key={i} className="flex gap-2">
                        {c.ok === true ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" aria-label="a favor" /> : c.ok === false ? <Minus className="mt-0.5 size-4 shrink-0 text-amber-400" aria-label="contra" /> : <span className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" aria-hidden="true" />}
                        <span>{c.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                {row.fix && row.fix.reasons.length > 4 && (
                  <section aria-label="Outros sinais">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Outros sinais de fix</h4>
                    <ul className="mt-2 space-y-1.5 text-sm">{row.fix.reasons.slice(4).map((x) => <li key={x.key} className="flex gap-2"><span className="w-7 shrink-0 font-mono text-xs font-black">{x.points > 0 ? "+" : ""}{x.points}</span><span>{x.text}</span></li>)}</ul>
                  </section>
                )}
                <FixExplainer />
              </div>
            )}
          </details>
        </div>
      )}
    </article>
  );
}

function SidesPanel({ teamA, teamB, money, counts }: { teamA: string; teamB: string; money: { A: number; B: number }; counts: { A: number; B: number } }) {
  const t = money.A + money.B;
  const pA = t > 0 ? money.A / t : 0.5;
  const side = (name: string, v: number, p: number, n: number, cls: string, right = false) => (
    <div className={"min-w-0 " + (right ? "text-right" : "")}>
      <p className={"truncate text-sm font-bold " + cls}>{name}</p>
      <p className="whitespace-nowrap font-mono text-xl font-black tabular-nums xl:text-2xl">{usd(v)}</p>
      <p className="text-xs text-muted-foreground">{t > 0 ? `${Math.round(p * 100)}% do dinheiro` : "sem dinheiro ainda"} · {n} {n === 1 ? "carteira" : "carteiras"}</p>
    </div>
  );
  return (
    <section className="rounded-xl border border-border/60 bg-background/40 p-4" aria-label="Dinheiro de cada lado">
      <p className="mb-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Dinheiro de cada lado</p>
      <div className="grid grid-cols-2 gap-4">{side(teamA, money.A, pA, counts.A, "text-team-a")}{side(teamB, money.B, 1 - pA, counts.B, "text-team-b", true)}</div>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="bg-team-a transition-all duration-700" style={{ width: `${pA * 100}%` }} />
        <div className="flex-1 bg-team-b" />
      </div>
    </section>
  );
}

function EliteInGame({ teamA, teamB, rows }: { teamA: string; teamB: string; rows: { wallet: string; alias: string | null; holding: "A" | "B" | null; usd: number }[] }) {
  return (
    <section className={"rounded-xl border p-4 " + (rows.length ? "border-yellow-400/45 bg-yellow-400/[0.05]" : "border-border/60")} aria-label="Carteiras elite neste jogo">
      <p className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground"><span className="text-yellow-300">♛</span> Elite neste jogo <span className="text-foreground">{rows.length}</span></p>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-border/50">
          {rows.map((w) => (
            <li key={w.wallet} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><WalletChip address={w.wallet} label={w.alias} /></span>
              <span className={"text-sm font-semibold " + (w.holding === "A" ? "text-team-a" : w.holding === "B" ? "text-team-b" : "text-muted-foreground")}>{w.holding === "A" ? teamA : w.holding === "B" ? teamB : "saiu"}</span>
              <span className="w-24 text-right font-mono text-sm font-black tabular-nums">{usd(w.usd)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1.5 text-sm text-muted-foreground">Nenhuma carteira elite entrou neste jogo até agora.</p>}
    </section>
  );
}

function NoticesFeed({ timezone }: { timezone: string }) {
  const read = useServerFn(getAlerts);
  const q = useQuery({ queryKey: ["alerts"], queryFn: () => read(), staleTime: 30_000, refetchInterval: 60_000 });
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

/** How the fix index works (the 12 signals), shown under "Mais detalhes". */
function FixExplainer() {
  return (
    <section aria-label="Como o 7x avalia">
      <div className="text-xs text-muted-foreground">
      <details className="text-xs text-muted-foreground" open>
        <summary className="cursor-pointer font-semibold">Como o 7x avalia (mesma linha de raciocínio em todo jogo)</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li><b className="text-foreground">Contexto</b>: nível do torneio, favorito na abertura e quanto um jogo desse nível costuma movimentar. Em tier S/1 todos os limites de dinheiro são 5x maiores; em tier 2, 2,5x.</li>
          <li><b className="text-foreground">Dinheiro anormal para o nível?</b> Aposta grande isolada e volume várias vezes acima do normal do nível.</li>
          <li><b className="text-foreground">Quem apostou?</b> Contas novas, contas criadas juntas, carteiras comprando juntas em minutos, troca de lado em massa. Apostador com lucro comprovado (profissional) <b>diminui</b> a suspeita.</li>
          <li><b className="text-foreground">Quando e como?</b> Dinheiro pesado no azarão, preço andando antes do jogo, um mapa com dinheiro de um lado só, compra a 15¢ contra o placar.</li>
          <li><b className="text-foreground">O jogo confirmou?</b> O azarão carregado de dinheiro venceu; histórico de suspeita dos times.</li>
          <li><b className="text-foreground">Veredito</b>: dinheiro sozinho nunca passa de "Atenção"; "Suspeita alta" exige 2 tipos de evidência diferentes (3 em tier S/1).</li>
        </ol>
        <p className="mt-1">Pontos: 0–19 Normal · 20–39 Atenção · 40–59 Suspeita · 60+ Suspeita alta. É um indício para investigar, não uma porcentagem nem prova. Negócios de resgate (97¢+) não contam.</p>
      </details>
      </div>
    </section>
  );
}
