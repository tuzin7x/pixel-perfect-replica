import { MoneySplit } from "@/features/terminal/components/money-split";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CircleDot, Siren, Swords } from "lucide-react";
import { currentUserQuery, matchesQuery, type MatchRow } from "@/lib/queries";
import { getIntegrityBoard } from "@/lib/integrity-monitor.functions";
import { LiveTradesFeed } from "@/features/terminal/components/live-trades-feed";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { FIX_LEVEL_LABEL, type FixLevel } from "@/lib/engine/fix-score";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "@/features/terminal/components/terminal-shared";

const iso = (ms: number) => new Date(ms).toISOString();
const card = "min-w-0 rounded-2xl border border-border/70 bg-card/80 p-4 sm:p-5";
const FIX_TONE: Record<FixLevel, string> = { normal: "text-emerald-300", atencao: "text-amber-300", suspeita: "text-orange-300", alta: "text-red-300" };

function SectionTitle({ icon: Icon, title, to, cta }: { icon: typeof Swords; title: string; to?: string; cta?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-bold"><Icon className="size-4 text-primary" aria-hidden="true" />{title}</h2>
      {to && <Link to={to} className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary hover:underline">{cta ?? "Ver tudo"} <ArrowRight className="size-4" aria-hidden="true" /></Link>}
    </div>
  );
}

function MatchLine({ m, timezone, money }: { m: MatchRow; timezone: string; money?: { A: number; B: number } | undefined }) {
  const live = m.status === "live";
  return (
    <li>
      <Link to="/partidas/$matchId" params={{ matchId: m.id }} className="flex min-h-12 items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{m.team1?.name ?? "A definir"} x {m.team2?.name ?? "A definir"}</span>
          <span className="block truncate text-xs text-muted-foreground">{m.tournament?.name ?? "Torneio"}{m.format ? " · " + String(m.format).toUpperCase() : ""}</span>
          {money && money.A + money.B > 0 && <span className="mt-1 block max-w-md"><MoneySplit teamA={m.team1?.name ?? "Time 1"} teamB={m.team2?.name ?? "Time 2"} A={money.A} B={money.B} compact /></span>}
        </span>
        <span className={"shrink-0 text-right text-xs " + (live ? "font-bold text-red-300" : "text-muted-foreground")}>
          {live ? <><CircleDot className="mr-1 inline size-3" aria-hidden="true" />ao vivo {m.team1_score ?? 0}–{m.team2_score ?? 0}</> : terminalDate(m.scheduled_at ?? null, timezone)}
        </span>
      </Link>
    </li>
  );
}

export function HomeView() {
  const { timezone } = useTerminalPreferences();
  const { data: me } = useQuery(currentUserQuery);
  const isAdmin = !!me?.isAdmin;
  const matches = useQuery(matchesQuery);
  const boardFn = useServerFn(getIntegrityBoard);
  const board = useQuery({ queryKey: ["integrity", "board"], queryFn: () => boardFn(), enabled: isAdmin, staleTime: 15_000, refetchInterval: 30_000 });

  const all = matches.data ?? [];
  // A series Polymarket already ended leaves the live list at once (owner 2026-11-23), before PandaScore closes it.
  const pmEnded = usePolymarketEnded(true);
  const live = all.filter((m) => m.status === "live" && !pmEnded[m.id]);

  const next = all.filter((m) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") >= Date.now() - 15 * 60_000).slice(0, 6);
  const rows = board.data?.rows ?? [];
  // Money on each side per match (owner 2026-11-24), from the same monitor board as Fixers.
  const moneyOf = new Map(rows.map((r) => [r.matchId, r.directional ?? { A: 0, B: 0 }] as const));
  // Same index as the Fixers screens (fix index, owner 2026-11-24): one number everywhere.
  const fixOf = (r: (typeof rows)[number]) => r.fix?.score ?? 0;
  const attention = [...rows].filter((r) => fixOf(r) >= 20).sort((a, b) => fixOf(b) - fixOf(a)).slice(0, 4);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">7x Intelligence</p>
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">O que está acontecendo agora</h1>
        <p className="text-sm text-muted-foreground">
          {matches.isLoading ? "Carregando partidas…" : `${live.length} partida(s) ao vivo e ${next.length} próxima(s).`}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={card + " lg:col-span-2"} aria-label="Partidas">
          <SectionTitle icon={Swords} title="Partidas" to="/partidas-anteriores" cta="Todas as partidas" />
          {matches.isError && <p role="alert" className="text-sm text-red-300">Não foi possível carregar as partidas.</p>}
          {!matches.isLoading && !live.length && !next.length && <p className="text-sm text-muted-foreground">Nenhuma partida ao vivo ou programada agora.</p>}
          <ul className="divide-y divide-border/50">
            {[...live, ...next].slice(0, 8).map((m) => <MatchLine key={m.id} m={m} timezone={timezone} money={moneyOf.get(m.id)} />)}
          </ul>
        </section>

        {isAdmin && (
          <section className={card} aria-label="Exigem atenção">
            <SectionTitle icon={Siren} title="Exigem atenção" to="/pro-terminal/jogos" cta="Fixers ao vivo" />
            {board.isLoading && <p className="text-sm text-muted-foreground">Lendo o fluxo de dinheiro das partidas…</p>}
            {board.isError && <p role="alert" className="text-sm text-red-300">Monitor indisponível agora.</p>}
            {board.data && !attention.length && <p className="text-sm text-muted-foreground">Nenhuma partida com índice de fix em Atenção ou acima agora.</p>}
            <ul className="space-y-2">
              {attention.map((r) => (
                <li key={r.matchId}>
                  <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: r.matchId }} className="block rounded-xl border border-border/60 p-3 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">{r.teamA} x {r.teamB}</p>
                      <p className={"text-sm font-bold " + FIX_TONE[r.fix?.level ?? "normal"]}>{FIX_LEVEL_LABEL[r.fix?.level ?? "normal"]} · {fixOf(r)} pts</p>
                    </div>
                    <p className="line-clamp-2 text-sm text-muted-foreground">{(r.fix?.reasons ?? []).slice(0, 2).map((x) => x.text).join(" · ")}</p>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">O índice mede sinais no mercado, não é prova nem probabilidade de manipulação.</p>
          </section>
        )}
      </div>

      {isAdmin && <LiveTradesFeed title="Operações ao vivo em todos os jogos" max={12} compact />}

      <p className="text-xs text-muted-foreground">
        Partidas atualizadas {matches.dataUpdatedAt ? terminalDate(iso(matches.dataUpdatedAt), timezone) : "—"}
        {isAdmin && board.dataUpdatedAt ? ` · monitor lido ${terminalDate(iso(board.dataUpdatedAt), timezone)}` : ""}.
      </p>
    </div>
  );
}
