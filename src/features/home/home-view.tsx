import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, ExternalLink, Play } from "lucide-react";
import { matchesQuery, type MatchRow } from "@/lib/queries";
import { getLiveBoard } from "@/lib/live-board.functions";
import type { LiveBoardRow } from "@/lib/live-board.server";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "@/features/terminal/components/terminal-shared";

const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");

function Logo({ url, name }: { url?: string | null | undefined; name: string }) {
  return url
    ? <img src={url} alt="" className="size-10 shrink-0 object-contain sm:size-12" loading="lazy" />
    : <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-black sm:size-12" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>;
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
      {pA !== null && (
        <div className="mt-4">
          <div className="flex justify-between font-mono text-xs font-bold"><span className="text-team-a">{Math.round(pA * 100)}% · {odd(pA)}</span><span className="text-team-b">{odd(1 - pA)} · {Math.round((1 - pA) * 100)}%</span></div>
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

/**
 * "Ao vivo" (owner 2026-11-25: "deixa a aba ao vivo só para assistir o jogo… ela tá meio morta, coloca coisas realmente
 * ao vivo e bem organizado"): live matches as cards with the series score, the live map and rounds and each team's
 * chance updating every few seconds, then the next matches. No Fixers data here.
 */
export function HomeView() {
  const { timezone } = useTerminalPreferences();
  const matches = useQuery(matchesQuery);
  const read = useServerFn(getLiveBoard);
  const board = useQuery({ queryKey: ["live-board-v1"], queryFn: () => read(), staleTime: 4000, refetchInterval: 5000, meta: { persist: false } });
  const byId = new Map((board.data ?? []).map((r) => [r.matchId, r]));
  const all = matches.data ?? [];
  const pmEnded = usePolymarketEnded(true);
  const live = all.filter((m) => m.status === "live" && !pmEnded[m.id]);
  const next = all.filter((m) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") >= Date.now() - 15 * 60_000).slice(0, 9);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight sm:text-3xl">
            <span className="size-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />Ao vivo
          </h1>
          <p className="text-sm text-muted-foreground">{matches.isLoading ? "Carregando…" : `${live.length} jogo(s) agora · ${next.length} a seguir`}</p>
        </div>
        <Link to="/partidas-anteriores" className="text-sm font-semibold text-primary hover:underline">Resultados anteriores</Link>
      </header>

      {matches.isError && <p role="alert" className="text-sm text-red-300">Não foi possível carregar as partidas.</p>}
      {!matches.isLoading && !live.length && (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nenhum jogo ao vivo agora. Os próximos estão abaixo.</p>
      )}
      {live.length > 0 && (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Jogos ao vivo">
          {live.map((m) => <LiveCard key={m.id} m={m} b={byId.get(m.id)} />)}
        </section>
      )}

      {next.length > 0 && (
        <section aria-label="Próximos jogos">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted-foreground"><CalendarClock className="size-4" aria-hidden="true" />A seguir</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {next.map((m) => <NextCard key={m.id} m={m} timezone={timezone} />)}
          </div>
        </section>
      )}
    </div>
  );
}
