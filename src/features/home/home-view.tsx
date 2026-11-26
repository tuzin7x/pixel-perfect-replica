import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, CheckCircle2, ExternalLink, Flame, Play, Trophy } from "lucide-react";
import { matchesQuery, recentlyClosedMatchesQuery, type MatchRow } from "@/lib/queries";
import { getLiveBoard } from "@/lib/live-board.functions";
import type { LiveBoardRow } from "@/lib/live-board.server";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "@/features/terminal/components/terminal-shared";

const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");

function Logo({ url, name }: { url?: string | null | undefined; name: string }) {
  return url
    ? <img src={url} alt="" className="size-10 shrink-0 object-contain sm:size-12" loading="lazy" />
    : <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-gradient-to-br from-muted to-card text-sm font-black text-muted-foreground sm:size-12" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>;
}

/** One live match: series score, live map and rounds, each team's chance right now, watch and Polymarket. */
function LiveCard({ m, b }: { m: MatchRow; b: LiveBoardRow | undefined }) {
  const A = m.team1?.name ?? "A definir", B = m.team2?.name ?? "A definir";
  const series = b?.series ?? [m.team1_score ?? 0, m.team2_score ?? 0];
  const pA = b?.priceA ?? null;
  return (
    <article className="relative overflow-hidden rounded-2xl border border-red-500/30 bg-gradient-to-b from-red-500/[0.07] to-card/90 p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-2 py-0.5 font-bold text-red-200">
          <span className="size-1.5 animate-pulse rounded-full bg-red-400" aria-hidden="true" />AO VIVO
        </span>
        <span className="min-w-0 truncate">{m.tournament?.name ?? "Torneio"}{m.format ? " · " + String(m.format).toUpperCase() : ""}</span>
      </div>
      <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex min-w-0 flex-col items-center gap-1.5 text-center"><Logo url={m.team1?.logo_url} name={A} /><span className="w-full truncate text-sm font-bold text-team-a">{A}</span></div>
        <div className="text-center">
          <p className="font-mono text-4xl font-black tabular-nums leading-none">{series[0]}<span className="mx-1 text-muted-foreground">:</span>{series[1]}</p>
          <p className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground">série</p>
          {b?.map && <p className="mt-1.5 rounded-full bg-muted px-2 py-0.5 font-mono text-xs font-bold">Mapa {b.map}{b.rounds ? ` · ${b.rounds[0]}–${b.rounds[1]}` : ""}</p>}
        </div>
        <div className="flex min-w-0 flex-col items-center gap-1.5 text-center"><Logo url={m.team2?.logo_url} name={B} /><span className="w-full truncate text-sm font-bold text-team-b">{B}</span></div>
      </div>
      {!!b?.played?.length && (
        <ul className="mt-3 flex flex-wrap justify-center gap-1.5" aria-label="Mapas jogados">
          {b.played.map((x) => (
            <li key={x.seq} className="rounded-md border border-border/70 px-1.5 py-0.5 font-mono text-[11px]">
              M{x.seq} <b className={x.a > x.b ? "text-team-a" : "text-muted-foreground"}>{x.a}</b>–<b className={x.b > x.a ? "text-team-b" : "text-muted-foreground"}>{x.b}</b>
            </li>
          ))}
        </ul>
      )}
      {pA !== null && (
        <div className="mt-4">
          <div className="flex justify-between font-mono text-xs font-bold"><span className="text-team-a">{Math.round(pA * 100)}%{pA > 0.03 && pA < 0.97 ? ` · ${odd(pA)}` : ""}</span><span className="text-team-b">{pA > 0.03 && pA < 0.97 ? `${odd(1 - pA)} · ` : ""}{Math.round((1 - pA) * 100)}%</span></div>
          <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-muted"><div className="bg-team-a transition-all duration-700" style={{ width: `${pA * 100}%` }} /><div className="flex-1 bg-team-b" /></div>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <Link to="/partidas/$matchId" params={{ matchId: m.id }} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground hover:opacity-90">
          <Play className="size-4" aria-hidden="true" />Assistir
        </Link>
        {b?.url && <a href={b.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-muted">Polymarket <ExternalLink className="size-3.5" aria-hidden="true" /></a>}
      </div>
    </article>
  );
}

function untilText(iso: string | null | undefined): string {
  const ms = Date.parse(iso ?? "") - Date.now();
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "começando";
  const m = Math.round(ms / 60_000);
  return m < 60 ? `em ${m} min` : m < 24 * 60 ? `em ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}` : "";
}

function NextCard({ m, timezone }: { m: MatchRow; timezone: string }) {
  const A = m.team1?.name ?? "A definir", B = m.team2?.name ?? "A definir";
  return (
    <Link to="/partidas/$matchId" params={{ matchId: m.id }} className="flex min-h-16 items-center gap-3 rounded-xl border border-border/70 bg-card/80 px-3 py-2.5 hover:border-primary/50">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{A} <span className="font-normal text-muted-foreground">vs</span> {B}</p>
        <p className="truncate text-[11px] text-muted-foreground">{m.tournament?.name ?? "Torneio"}{m.format ? " · " + String(m.format).toUpperCase() : ""}</p>
      </div>
      <div className="shrink-0 text-right text-xs">
        <p className="font-semibold">{untilText(m.scheduled_at)}</p>
        <p className="text-muted-foreground">{terminalDate(m.scheduled_at ?? null, timezone)}</p>
      </div>
    </Link>
  );
}

const TIER_RANK: Record<string, number> = { s: 0, a: 1, b: 2, c: 3, d: 4 };
const tierOf = (m: MatchRow) => String((m.tournament as { tier?: string | null } | null)?.tier ?? "").toLowerCase();
const known = (m: MatchRow) => !!m.team1?.name && !!m.team2?.name;

/** Ticks every 30 s so countdowns move without a refetch. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function countdown(iso: string | null | undefined, now: number): string {
  const ms = Date.parse(iso ?? "") - now;
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 0) return "começando";
  const m = Math.floor(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}`;
}

/** Biggest match of the next 24 h (best tier, then soonest), with a countdown. */
function BigNext({ m, now, timezone }: { m: MatchRow; now: number; timezone: string }) {
  const A = m.team1?.name ?? "", B = m.team2?.name ?? "";
  return (
    <Link to="/partidas/$matchId" params={{ matchId: m.id }} className="flex h-full flex-col justify-center rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/15 to-card/90 p-4 hover:border-primary/70">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-primary"><Trophy className="size-3.5" aria-hidden="true" />Próximo jogo grande</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col items-center gap-1 text-center"><Logo url={m.team1?.logo_url} name={A} /><span className="w-full truncate text-xs font-bold">{A}</span></div>
        <div className="text-center">
          <p className="font-mono text-2xl font-black tabular-nums">{countdown(m.scheduled_at, now)}</p>
          <p className="text-[11px] text-muted-foreground">{terminalDate(m.scheduled_at ?? null, timezone)}</p>
        </div>
        <div className="flex min-w-0 flex-col items-center gap-1 text-center"><Logo url={m.team2?.logo_url} name={B} /><span className="w-full truncate text-xs font-bold">{B}</span></div>
      </div>
      <p className="mt-2 truncate text-center text-[11px] text-muted-foreground">{m.tournament?.name ?? "Torneio"}{m.format ? " · " + String(m.format).toUpperCase() : ""}</p>
    </Link>
  );
}

type Closed = { id: string; scheduled_at: string | null; team1_score: number | null; team2_score: number | null; winner_team_id: string | null; team1_id: string | null; team2_id: string | null;
  team1: { name: string | null } | null; team2: { name: string | null } | null; tournament: { name: string | null } | null; status: string };

/** Latest results of the last hours: winner in bold, the score. */
function JustEnded({ rows }: { rows: Closed[] }) {
  return (
    <section className="rounded-2xl border border-border/70 bg-card/80 p-4" aria-label="Acabou de terminar">
      <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground"><CheckCircle2 className="size-3.5" aria-hidden="true" />Acabou de terminar</h2>
      {!rows.length ? <p className="text-xs text-muted-foreground">Nenhum jogo terminou nas últimas horas.</p> : (
        <ul className="divide-y divide-border/50">
          {rows.map((r) => {
            const wA = r.winner_team_id && r.winner_team_id === r.team1_id, wB = r.winner_team_id && r.winner_team_id === r.team2_id;
            return (
              <li key={r.id}>
                <Link to="/partidas/$matchId" params={{ matchId: r.id }} className="flex items-center gap-2 py-2 text-sm hover:text-primary">
                  <span className="min-w-0 flex-1 truncate">
                    <span className={wA ? "font-bold" : "text-muted-foreground"}>{r.team1?.name ?? "?"}</span>
                    <span className="mx-1 text-xs text-muted-foreground">vs</span>
                    <span className={wB ? "font-bold" : "text-muted-foreground"}>{r.team2?.name ?? "?"}</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-bold tabular-nums">{r.team1_score ?? 0}–{r.team2_score ?? 0}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * "Ao vivo" (owner 2026-11-25/26: "só para assistir o jogo… tá meio vazio"): live matches as cards (series score, live
 * map and rounds, maps played, each team's chance every few seconds); beside them today's summary with a tournament
 * filter, the next big match with a countdown and the latest results; then the next matches by time. No Fixers data.
 */
export function HomeView() {
  const { timezone } = useTerminalPreferences();
  const now = useNow();
  const matches = useQuery(matchesQuery);
  const closed = useQuery(recentlyClosedMatchesQuery);
  const read = useServerFn(getLiveBoard);
  const board = useQuery({ queryKey: ["live-board-v2"], queryFn: () => read(), staleTime: 4000, refetchInterval: 5000, meta: { persist: false } });
  const byId = new Map((board.data ?? []).map((r) => [r.matchId, r]));
  const [tour, setTour] = useState<string | null>(null);
  const all = matches.data ?? [];
  const pmEnded = usePolymarketEnded(true);
  const endOfDay = new Date(now); endOfDay.setHours(23, 59, 59, 999);
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  const liveAll = all.filter((m) => m.status === "live" && !pmEnded[m.id]);
  const upcomingAll = all.filter((m) => m.status === "upcoming" && known(m) && Date.parse(m.scheduled_at ?? "") >= now - 15 * 60_000);
  const todayUp = upcomingAll.filter((m) => Date.parse(m.scheduled_at ?? "") <= endOfDay.getTime());
  const ended = ((closed.data ?? []) as unknown as Closed[]).filter((r) => r.status === "finished");
  const endedToday = ended.filter((r) => Date.parse(r.scheduled_at ?? "") >= startOfDay.getTime());
  const tours = [...new Set([...liveAll, ...todayUp].map((m) => m.tournament?.name).filter((x): x is string => !!x))].slice(0, 5);
  const inTour = (m: MatchRow) => !tour || m.tournament?.name === tour;
  const live = liveAll.filter(inTour);
  const next = upcomingAll.filter(inTour).slice(0, 12);
  const soon = next.filter((m) => Date.parse(m.scheduled_at ?? "") - now <= 3 * 3_600_000);
  const later = next.filter((m) => Date.parse(m.scheduled_at ?? "") - now > 3 * 3_600_000);
  const big = upcomingAll.filter((m) => Date.parse(m.scheduled_at ?? "") - now <= 24 * 3_600_000)
    .sort((x, y) => (TIER_RANK[tierOf(x)] ?? 9) - (TIER_RANK[tierOf(y)] ?? 9) || Date.parse(x.scheduled_at ?? "") - Date.parse(y.scheduled_at ?? ""))[0];
  const group = (title: string, rows: MatchRow[]) => rows.length > 0 && (
    <div>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{rows.map((m) => <NextCard key={m.id} m={m} timezone={timezone} />)}</div>
    </div>
  );
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight sm:text-3xl">
          <span className="size-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />Ao vivo
        </h1>
        <Link to="/partidas-anteriores" className="pb-1 text-sm font-semibold text-primary hover:underline">Resultados anteriores →</Link>
      </header>

      {/* Today in one line + tournament filter. */}
      <section className="flex flex-wrap items-center gap-2" aria-label="Hoje">
        {[
          { n: liveAll.length, l: "ao vivo", c: "text-red-300" },
          { n: todayUp.length, l: "ainda hoje", c: "text-foreground" },
          { n: endedToday.length, l: "encerrados hoje", c: "text-muted-foreground" },
        ].map((x) => (
          <span key={x.l} className="rounded-xl border border-border/70 bg-card/80 px-3 py-1.5 text-sm"><b className={"font-mono " + x.c}>{x.n}</b> <span className="text-muted-foreground">{x.l}</span></span>
        ))}
        {tours.length > 1 && <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />}
        {tours.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por campeonato">
            <button type="button" aria-pressed={!tour} onClick={() => setTour(null)} className={"rounded-full border px-2.5 py-1 text-xs font-semibold " + (!tour ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground hover:text-foreground")}>Todos</button>
            {tours.map((t) => (
              <button key={t} type="button" aria-pressed={tour === t} onClick={() => setTour(tour === t ? null : t)}
                className={"max-w-[14rem] truncate rounded-full border px-2.5 py-1 text-xs font-semibold " + (tour === t ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground hover:text-foreground")}>{t}</button>
            ))}
          </div>
        )}
      </section>

      {matches.isError && <p role="alert" className="text-sm text-red-300">Não foi possível carregar as partidas.</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {live.length > 0 ? (
            <section className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Jogos ao vivo">
              {live.map((m) => <LiveCard key={m.id} m={m} b={byId.get(m.id)} />)}
              {/* Odd number of live cards: the next big match fills the free slot beside them. */}
              {big && live.length % 2 === 1 && <div className="hidden md:block"><BigNext m={big} now={now} timezone={timezone} /></div>}
            </section>
          ) : !matches.isLoading && (
            <p className="flex items-center gap-2 rounded-2xl border border-dashed border-border p-5 text-sm text-muted-foreground"><Flame className="size-4" aria-hidden="true" />Nenhum jogo ao vivo agora{tour ? " neste campeonato" : ""}. O próximo grande está ao lado.</p>
          )}
          {next.length > 0 && (
            <section className="space-y-3" aria-label="Próximos jogos">
              <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted-foreground"><CalendarClock className="size-4" aria-hidden="true" />A seguir</h2>
              {group("Em breve · até 3 h", soon)}
              {group("Mais tarde", later)}
            </section>
          )}
        </div>
        <aside className="space-y-4" aria-label="Resumo">
          {big && <div className={live.length % 2 === 1 ? "md:hidden" : ""}><BigNext m={big} now={now} timezone={timezone} /></div>}
          <JustEnded rows={ended.slice(0, 6)} />
        </aside>
      </div>
    </div>
  );
}
