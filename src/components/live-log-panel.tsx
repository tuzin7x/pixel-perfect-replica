import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Pause, Play, ScrollText } from "lucide-react";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { getGridLive, getLiveTrades } from "@/lib/integrity-monitor.functions";
import { gridLines, type GridSeriesState } from "@/lib/engine/grid-score";
import { currentUserQuery } from "@/lib/queries";
import { useEliteSet } from "@/lib/use-elite-wallets";
import { usePendingTrades } from "@/features/terminal/components/use-pending-trades";
import { marketChip } from "@/features/terminal/lib/terminal-friendly-copy";
import { clockMs, delayText, markBeforeScore, mergeLog, oddsMoveRow, pendingRow, tradeRow, type LogKind, type LogRow } from "@/lib/engine/live-log";

const FILTERS: { key: LogKind | "tudo"; label: string }[] = [
  { key: "tudo", label: "Tudo" }, { key: "placar", label: "Placar" }, { key: "odds", label: "Odds" }, { key: "dinheiro", label: "Dinheiro" }, { key: "carteira", label: "Carteiras" },
];
const TONE: Record<string, string> = {
  a: "text-team-a", b: "text-team-b", up: "text-emerald-300", down: "text-red-300", warn: "text-orange-300", elite: "text-yellow-200",
};
const DOT: Record<LogKind, string> = { placar: "bg-sky-400", odds: "bg-violet-400", dinheiro: "bg-emerald-400", carteira: "bg-yellow-300" };

/**
 * Live Log (owner 2026-11-25): rounds and maps from the official sports state, odds moves of 2+ pp from the book,
 * orders matched before the block and on-chain fills of US$ 100+ with elite / suspicious wallets, newest on top, each
 * with the millisecond the 7x received it and the delay to the source time. Kills, bomb and economy are not shown:
 * no free authorized source (R52). Display only.
 */
export function LiveLogPanel({ entries, quote, matchId, team1, team2, tz }: {
  entries: { id: number; at: number; kind: string; text: string }[];
  quote: QuoteResult | undefined | null; matchId: string; team1: string; team2: string; tz: string;
}) {
  const { data: me } = useQuery(currentUserQuery);
  const staff = !!(me as { isAdmin?: boolean } | null | undefined)?.isAdmin;
  const elite = useEliteSet();
  // Odds: team 1's chance from the live book (mid of bid/ask), logged every 2+ pp move.
  const [oddsRows, setOddsRows] = useState<LogRow[]>([]);
  const last = useRef<{ p: number; at: number } | null>(null);
  const bid = quote?.team1?.bid ?? null, ask = quote?.team1?.ask ?? null;
  useEffect(() => {
    const p = bid != null && ask != null ? (bid + ask) / 2 : ask;
    if (p == null || !(p > 0 && p < 1)) return;
    const now = Date.now();
    if (!last.current) { last.current = { p, at: now }; return; }
    const row = oddsMoveRow(last.current, { p, at: now }, team1, team2);
    if (row) { last.current = { p, at: now }; setOddsRows((r) => [row, ...r].slice(0, 200)); }
  }, [bid, ask, team1, team2]);
  // GRID score via Polymarket (owner 2026-11-25): round by round, read every 1,5 s while the series is on.
  const readGrid = useServerFn(getGridLive);
  const grid = useQuery({ queryKey: ["grid-live", quote?.eventId ?? ""], queryFn: () => readGrid({ data: { eventId: quote!.eventId } }), enabled: !!quote?.eventId,
    refetchInterval: (q) => (q.state.data && !q.state.data.seriesId ? false : q.state.data?.state?.finished ? false : 1500), staleTime: 1000, meta: { persist: false } });
  const [gridRows, setGridRows] = useState<LogRow[]>([]);
  const lastGrid = useRef<GridSeriesState | null>(null);
  useEffect(() => {
    const st = grid.data?.state;
    if (!st) return;
    const now = Date.now();
    const lines = gridLines(lastGrid.current, st, team1, team2);
    lastGrid.current = st;
    if (lines.length) setGridRows((r) => [...lines.map((l, k) => ({ id: `grid:${l.key}`, at: now + k / 1000, kind: "placar" as const, tone: l.side === 0 ? ("a" as const) : l.side === 1 ? ("b" as const) : null,
      text: `${l.text} · GRID` })), ...r].slice(0, 300));
  }, [grid.data, team1, team2]);
  // Confirmed fills (staff: the same read as "Operações ao vivo") and orders matched before the block.
  const read = useServerFn(getLiveTrades);
  const trades = useQuery({ queryKey: ["integrity", "trades", matchId], queryFn: () => read({ data: { matchId } }), enabled: staff, staleTime: 1000, refetchInterval: 15_000 });
  const confirmed = useMemo(() => (trades.data?.trades ?? []).map((t) => ({ token: t.token, size: t.size, ts: t.ts })), [trades.data]);
  const pending = usePendingTrades(matchId, confirmed);
  const [filter, setFilter] = useState<LogKind | "tudo">("tudo");
  const [paused, setPaused] = useState<LogRow[] | null>(null);
  const live = useMemo(() => {
    const sports: LogRow[] = entries.map((e) => ({ id: `sp:${e.id}:${e.at}`, at: e.at, kind: "placar", text: e.text,
      tone: e.text.includes(": " + team1) ? "a" : e.text.includes(": " + team2) ? "b" : null }));
    // Trades at 98¢+ or 2¢- are redemptions of an already decided market, not live money (owner 2026-11-25 print).
    const fills = (trades.data?.trades ?? []).filter((t) => t.usd >= 100 && t.price > 0.02 && t.price < 0.98).map((t) => tradeRow({
      id: t.id, ts: t.ts, usd: t.usd, outcome: t.outcome, side: t.side, price: t.price, wallet: t.wallet, alias: t.alias, market: t.market ? marketChip(t.market) : null,
      totalUsd: t.totalUsd, role: elite.has(t.wallet.toLowerCase()) ? "elite" : t.marked ? "suspeita" : null,
    }));
    const pend = pending.filter((p) => p.usd >= 100 && p.price > 0.02 && p.price < 0.98).map((p) => pendingRow({ ...p, market: marketChip(p.market) }));
    // With GRID, its round-by-round score replaces the slower sports channel rounds.
    const score = gridRows.length ? sports.filter((r) => !/round/i.test(r.text)) : sports;
    return markBeforeScore(mergeLog(gridRows, score, oddsRows, pend, fills));
  }, [entries, oddsRows, trades.data, pending, elite, team1, team2, gridRows]);
  const rows = (paused ?? live).filter((r) => filter === "tudo" || r.kind === filter);
  const copy = () => { void navigator.clipboard?.writeText(rows.slice().reverse().map((r) => `${clockMs(r.at, tz)}  ${r.text}`).join("\n")).catch(() => {}); };
  return (
    <section className="overflow-hidden rounded-xl border border-border/70 bg-card" aria-label="Live Log da partida">
      <header className="flex flex-wrap items-center gap-2 border-b bg-muted/10 px-3 py-2">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold"><ScrollText className="size-3.5 text-primary" aria-hidden="true" />Live Log</h2>
        <span className="text-[10px] text-muted-foreground">horário com milésimos · atraso da fonte</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setPaused((p) => (p ? null : live))} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[11px] font-semibold hover:bg-muted" aria-pressed={!!paused}>
            {paused ? <><Play className="size-3" />Continuar</> : <><Pause className="size-3" />Pausar</>}
          </button>
          <button type="button" onClick={copy} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[11px] font-semibold hover:bg-muted"><Copy className="size-3" />Copiar</button>
        </div>
      </header>
      <div className="flex flex-wrap gap-1 px-3 pt-2" role="group" aria-label="Filtrar o log">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
            className={"min-h-7 rounded-full border px-2.5 text-[11px] font-semibold " + (filter === f.key ? "border-primary/60 bg-primary/15 text-foreground" : "border-border text-muted-foreground")}>
            {f.label}
          </button>
        ))}
      </div>
      <ol role="log" aria-live="off" className="max-h-96 space-y-0.5 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-5">
        {!rows.length && <li className="font-sans text-xs text-muted-foreground">Aguardando eventos: rounds, mudanças de odd e apostas de US$ 100+ aparecem aqui assim que chegam.</li>}
        {rows.map((r) => {
          const d = delayText(r);
          return (
            <li key={r.id} className={"grid grid-cols-[6.6rem_0.5rem_minmax(0,1fr)] items-start gap-2 rounded px-1 " + (r.beforeScore ? "bg-orange-500/10" : "")}>
              <time className="tabular-nums text-muted-foreground" dateTime={new Date(r.at).toISOString()}>{clockMs(r.at, tz)}</time>
              <span className={"mt-1.5 size-2 rounded-full " + DOT[r.kind]} aria-hidden="true" />
              <span className={"min-w-0 break-words font-sans [overflow-wrap:anywhere] " + (r.tone ? TONE[r.tone] ?? "" : "")}>
                {r.text}
                {d && <span className="ml-1.5 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">{d}</span>}
                {r.beforeScore && <span className="ml-1.5 rounded bg-orange-500/20 px-1 text-[10px] font-bold text-orange-200">odd andou antes do placar</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="border-t px-3 py-1.5 text-[10px] text-muted-foreground">
        Fontes: placar da Polymarket{grid.data?.seriesId ? " (GRID, round a round)" : ""}, livro de ofertas (CLOB) e blockchain. Em CS2 a Polymarket não publica abates, jogadores vivos nem economia (esse painel dela existe só para LoL).
        {!staff && " Apostas aparecem só para a equipe."}
      </p>
    </section>
  );
}
