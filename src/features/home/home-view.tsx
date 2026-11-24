import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Bot, CircleDot, Clock, Siren, Swords, WalletCards } from "lucide-react";
import { currentUserQuery, matchesQuery, recentlyClosedMatchesQuery, type MatchRow } from "@/lib/queries";
import { getIntegrityBoard } from "@/lib/integrity-monitor.functions";
import { getMyOperationsSettings, getMyPolymarket } from "@/lib/operations.functions";
import { LiveTradesFeed } from "@/features/terminal/components/live-trades-feed";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";
import { FIX_LEVEL_LABEL, type FixLevel } from "@/lib/engine/fix-score";
import { BOT_PICKS_PAUSED } from "@/lib/bot-pause";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { terminalDate } from "@/features/terminal/components/terminal-shared";

const LAST_VISIT_KEY = "7x-home-last-visit";
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const iso = (ms: number) => new Date(ms).toISOString();
const card = "min-w-0 rounded-2xl border border-border/70 bg-card/80 p-4 sm:p-5";
const FIX_TONE: Record<FixLevel, string> = { normal: "text-emerald-300", atencao: "text-amber-300", suspeita: "text-orange-300", alta: "text-red-300" };

function readLocal(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function SectionTitle({ icon: Icon, title, to, cta }: { icon: typeof Swords; title: string; to?: string; cta?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-bold"><Icon className="size-4 text-primary" aria-hidden="true" />{title}</h2>
      {to && <Link to={to} className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary hover:underline">{cta ?? "Ver tudo"} <ArrowRight className="size-4" aria-hidden="true" /></Link>}
    </div>
  );
}

function MatchLine({ m, timezone, ended }: { m: MatchRow; timezone: string; ended?: { score: string | null } }) {
  const live = m.status === "live" && !ended;
  return (
    <li>
      <Link to="/partidas/$matchId" params={{ matchId: m.id }} className="flex min-h-12 items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{m.team1?.name ?? "A definir"} x {m.team2?.name ?? "A definir"}</span>
          <span className="block truncate text-xs text-muted-foreground">{m.tournament?.name ?? "Torneio"}{m.format ? " · " + String(m.format).toUpperCase() : ""}</span>
        </span>
        <span className={"shrink-0 text-right text-xs " + (ended ? "font-bold text-emerald-300" : live ? "font-bold text-red-300" : "text-muted-foreground")}>
          {ended ? <>acabou{ended.score ? " " + ended.score : ""}</> : live ? <><CircleDot className="mr-1 inline size-3" aria-hidden="true" />ao vivo {m.team1_score ?? 0}–{m.team2_score ?? 0}</> : terminalDate(m.scheduled_at ?? null, timezone)}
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
  const [address, setAddress] = useState<string | null>(null);
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  useEffect(() => {
    const lv = Number(readLocal(LAST_VISIT_KEY));
    setLastVisit(Number.isFinite(lv) && lv > 0 ? lv : null);
    try { window.localStorage.setItem(LAST_VISIT_KEY, String(Date.now())); } catch { /* ignore */ }
  }, []);
  // The connected address is per account, saved on the server (never a browser copy shared by accounts).
  const settingsFn = useServerFn(getMyOperationsSettings);
  const settings = useQuery({ queryKey: ["operations", "settings"], queryFn: () => settingsFn(), enabled: isAdmin, staleTime: 5 * 60_000, meta: { persist: false } });
  useEffect(() => { setAddress(settings.data?.address ?? null); }, [settings.data?.address]);
  const accountFn = useServerFn(getMyPolymarket);
  const account = useQuery({ queryKey: ["operations", "account", address], queryFn: () => accountFn({ data: { address: address! } }), enabled: isAdmin && !!address && /^0x[0-9a-fA-F]{40}$/.test(address), staleTime: 60_000, meta: { persist: false } });

  const all = matches.data ?? [];
  // A series Polymarket already ended leaves the live list at once (owner 2026-11-23), before PandaScore closes it.
  const pmEnded = usePolymarketEnded(true);
  const live = all.filter((m) => m.status === "live" && !pmEnded[m.id]);
  // Games that just ended stay on the list as "acabou" (owner 2026-11-24) instead of vanishing: first the ones the
  // Polymarket (or its live channel) already ended, then the ones the official source closed in the last 90 min.
  const closed = useQuery({ ...recentlyClosedMatchesQuery });
  const endedRows: { m: MatchRow; score: string | null }[] = [
    ...all.filter((m) => m.status === "live" && pmEnded[m.id] && !pmEnded[m.id]!.stale).map((m) => ({ m, score: null })),
    // The official source closed it in the last 90 min (row update time; the start time says nothing about the end).
    ...((closed.data ?? []) as unknown as (MatchRow & { updated_at?: string })[]).filter((m) => m.status === "finished" && Date.parse(m.updated_at ?? "") >= Date.now() - 90 * 60_000)
      .map((m) => ({ m, score: m.team1_score != null && m.team2_score != null ? `${m.team1_score}–${m.team2_score}` : null })),
  ].slice(0, 4);
  const next = all.filter((m) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") >= Date.now() - 15 * 60_000).slice(0, 6);
  const rows = board.data?.rows ?? [];
  // Same index as the Fixers screens (fix index, owner 2026-11-24): one number everywhere.
  const fixOf = (r: (typeof rows)[number]) => r.fix?.score ?? 0;
  const attention = [...rows].filter((r) => fixOf(r) >= 20).sort((a, b) => fixOf(b) - fixOf(a)).slice(0, 4);
  const money = [...rows].sort((a, b) => b.totalUsd - a.totalUsd).slice(0, 4);
  const newSince = lastVisit ? rows.filter((r) => r.entry && r.entry.enteredAt > lastVisit).length : null;
  const highSince = lastVisit ? rows.filter((r) => fixOf(r) >= 60 && r.kickoffMs > lastVisit - 6 * 3_600_000).length : null;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">7x Intelligence</p>
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">O que está acontecendo agora</h1>
        <p className="text-sm text-muted-foreground">
          {matches.isLoading ? "Carregando partidas…" : `${live.length} partida(s) ao vivo e ${next.length} próxima(s).`}
          {isAdmin && board.data && ` Monitor de integridade com ${rows.length} partida(s) vinculadas à Polymarket.`}
        </p>
        {lastVisit && isAdmin && (
          <p className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
            Desde a sua última visita ({terminalDate(iso(lastVisit), timezone)}): {highSince ?? 0} partida(s) com suspeita alta ou mais e {newSince ?? 0} nova(s) entrada(s) simulada(s).
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={card + " lg:col-span-2"} aria-label="Partidas">
          <SectionTitle icon={Swords} title="Partidas" to="/partidas-anteriores" cta="Todas as partidas" />
          {matches.isError && <p role="alert" className="text-sm text-red-300">Não foi possível carregar as partidas.</p>}
          {!matches.isLoading && !live.length && !next.length && <p className="text-sm text-muted-foreground">Nenhuma partida ao vivo ou programada agora.</p>}
          <ul className="divide-y divide-border/50">
            {live.slice(0, 8).map((m) => <MatchLine key={m.id} m={m} timezone={timezone} />)}
            {endedRows.map(({ m, score }) => <MatchLine key={m.id} m={m} timezone={timezone} ended={{ score }} />)}
            {next.slice(0, Math.max(0, 8 - live.length - endedRows.length)).map((m) => <MatchLine key={m.id} m={m} timezone={timezone} />)}
          </ul>
        </section>

        <section className={card} aria-label="7x Predict">
          <SectionTitle icon={Bot} title="7x Predict" to="/painel" cta="Abrir" />
          <p className="text-sm">{BOT_PICKS_PAUSED ? "O bot de previsões está pausado: nenhuma previsão nova é registrada. O histórico e o WinRate continuam disponíveis." : "Previsões oficiais registradas antes de cada partida."}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/bot-winrate" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm hover:border-primary/60">WinRate</Link>
            <Link to="/historico" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm hover:border-primary/60">Histórico</Link>
          </div>
        </section>
      </div>

      {isAdmin && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className={card + " lg:col-span-2"} aria-label="Exigem atenção">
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
                      <p className={"text-sm font-bold " + FIX_TONE[r.fix?.level ?? "normal"]}>Fix {fixOf(r)}/100 · {FIX_LEVEL_LABEL[r.fix?.level ?? "normal"]}</p>
                    </div>
                    <p className="line-clamp-2 text-sm text-muted-foreground">{(r.fix?.reasons ?? []).slice(0, 2).map((x) => x.text).join(" · ")}</p>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">O índice mede sinais no mercado, não é prova nem probabilidade de manipulação.</p>
          </section>

          <section className={card} aria-label="Minha conta">
            <SectionTitle icon={WalletCards} title="Minha Polymarket" to="/operacoes" cta="Operações" />
            {!address && <p className="text-sm text-muted-foreground">Nenhuma conta conectada. Conecte pelo endereço público em Operações.</p>}
            {address && account.isLoading && <p className="text-sm text-muted-foreground">Lendo a conta…</p>}
            {account.data && (
              <>
                <p className="text-2xl font-black">{account.data.valueUsd == null ? "indisponível" : usd(account.data.valueUsd)}</p>
                <p className="text-sm text-muted-foreground">em {account.data.open?.length ?? 0} posição(ões) aberta(s)</p>
              </>
            )}
            <p className="mt-3 text-xs text-muted-foreground">Ordens reais estão bloqueadas: a Polymarket só permite fechar posições a partir do Brasil.</p>
          </section>
        </div>
      )}

      {isAdmin && <LiveTradesFeed title="Operações ao vivo em todos os jogos" max={25} compact />}
      {isAdmin && money.length > 0 && (
        <section className={card} aria-label="Onde o dinheiro entrou">
          <SectionTitle icon={Clock} title="Onde mais entrou dinheiro (registrado pelo 7x)" to="/pro-terminal/market-flow" cta="Fluxo do dinheiro" />
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {money.map((r) => (
              <li key={r.matchId} className="min-w-0">
                <Link to="/pro-terminal/integridade/$matchId" params={{ matchId: r.matchId }} className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2 hover:border-primary/50">
                  <span className="min-w-0 truncate font-semibold">{r.teamA} x {r.teamB}</span>
                  <span className="shrink-0 text-sm">{usd(r.totalUsd)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Volume capturado pelo coletor, que lê parte dos mercados por rodada; não é o volume total da Polymarket.</p>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Partidas atualizadas {matches.dataUpdatedAt ? terminalDate(iso(matches.dataUpdatedAt), timezone) : "—"}
        {isAdmin && board.dataUpdatedAt ? ` · monitor lido ${terminalDate(iso(board.dataUpdatedAt), timezone)}` : ""}. Não é transmissão contínua: cada bloco mostra a última leitura recebida.
      </p>
    </div>
  );
}
