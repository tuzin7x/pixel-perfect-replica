import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Activity, Siren } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getLiveTrades } from "@/lib/integrity-monitor.functions";
import { QuickBet } from "@/features/operations/quick-bet";
import { WalletChip } from "@/components/wallet-chip";
import { marketChip } from "@/features/terminal/lib/terminal-friendly-copy";
import { usePendingTrades, type PendingTrade } from "./use-pending-trades";

type Trade = NonNullable<Awaited<ReturnType<typeof getLiveTrades>>>["trades"][number];
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const ago = (ms: number, now: number) => {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 5 ? "agora" : s < 60 ? `há ${s} s` : s < 3600 ? `há ${Math.floor(s / 60)} min` : s < 172_800 ? `há ${Math.floor(s / 3600)} h` : `há ${Math.floor(s / 86_400)} d`;
};
/** Stable two-colour gradient per address (an avatar without any external image). */
const hue = (a: string) => parseInt(a.slice(2, 8), 16) % 360;
// Owner 2026-11-25: only movements of US$ 100+ are tracked anywhere on the site.
const MINS = [100, 500, 1000] as const;
/** "SÉRIE", "MAPA 1", "TOTAL DE MAPAS", "HANDICAP -1.5"… from the market title (`marketChip`). */
const marketKey = (title: string | null | undefined) => (title ? marketChip(title) : "MERCADO");
const marketLabel = (k: string) => (k === "SÉRIE" ? "Vencedor da série" : k === "MERCADO" ? "Outro mercado" : k.charAt(0) + k.slice(1).toLowerCase());
/** Market chip next to the side (owner 2026-11-23: "não está especificando qual mercado"). */
const marketChipText = (k: string) => (k === "SÉRIE" ? "SÉRIE" : k === "MERCADO" ? "OUTRO" : k);
const marketTone = (k: string) => (k === "SÉRIE" ? "bg-primary/20 text-primary" : k.startsWith("MAPA") ? "bg-sky-500/20 text-sky-300" : k.startsWith("TOTAL") ? "bg-amber-500/20 text-amber-300" : "bg-fuchsia-500/20 text-fuchsia-300");
const marketOrder = (k: string) => (k === "SÉRIE" ? 0 : k.startsWith("MAPA") ? 1 + Number(k.slice(5) || 0) : k.startsWith("TOTAL") ? 10 : k.startsWith("HANDICAP") ? 11 : 20);

/** Pure: one realtime `live_fills` row merged into the feed (same id and aggregation as the server's `aggregateFills`). */
export function mergeLiveRow(trades: Trade[], r: any): Trade[] {
  const wallet = String(r.wallet).toLowerCase(), token = String(r.token_id ?? ""), side = r.side === "SELL" ? "SELL" : "BUY";
  const id = `${r.tx_hash}|${wallet}|${side}|${token}`;
  const size = Number(r.size) || 0, usdv = Number(r.usd) || 0;
  const ts = Date.parse(r.block_time ?? r.received_at ?? "") || Date.now();
  const cur = trades.find((t) => t.id === id);
  if (cur) {
    const next = { ...cur, size: cur.size + size, usd: cur.usd + usdv, ts: Math.max(cur.ts, ts) };
    next.price = next.size > 0 ? next.usd / next.size : cur.price;
    return trades.map((t) => (t.id === id ? next : t));
  }
  const same = trades.find((t) => t.condition === String(r.condition_id).toLowerCase());
  // Position until the next read (≈1,5 s) confirms it: the newest known total of this wallet in this outcome.
  const last = trades.filter((t) => t.wallet === wallet && t.token === token && t.totalUsd != null).sort((a, b) => b.ts - a.ts)[0];
  const prevUsd = last ? (last.totalUsd as number) : null;
  const totalUsd = prevUsd == null ? null : side === "BUY" ? prevUsd + usdv : Math.max(0, prevUsd - usdv);
  const row = { id, tx: r.tx_hash, wallet, side, condition: String(r.condition_id).toLowerCase(), outcome: r.outcome ?? null, token, size, usd: usdv,
    price: size > 0 ? usdv / size : Number(r.price) || 0, ts, matchId: r.match_id ?? null, prevUsd, totalUsd, alias: null,
    market: same?.market ?? null, match: same?.match ?? null, marked: false } as unknown as Trade;
  return [row, ...trades];
}

/**
 * Live trades of one match (or of every live/upcoming match): each buy or sell of US$ 100+ appears by itself,
 * newest on top, sliding in, with the wallet's position in that outcome before and after it (owner 2026-11-25).
 * Realtime: the collector's insert into `live_fills` triggers a refetch (~1-3 s from the block); a 15 s poll is the fallback.
 */
export function LiveTradesFeed({ matchId = null, title = "Operações ao vivo", max = 30, compact = false }: { matchId?: string | null; title?: string; max?: number; compact?: boolean }) {
  // No fixed cap (owner 2026-11-24, "tire todos os limites"): `max` is only the first screenful; "Mostrar mais" adds more.
  const [shown, setShown] = useState(max);
  const read = useServerFn(getLiveTrades);
  const key = ["integrity", "trades", matchId ?? "all"] as const;
  // Whole match only once the viewer asks past the first page (owner 2026-11-25: fast first view, nothing left out).
  const [full, setFull] = useState(false);
  const q = useQuery({ queryKey: full ? [...key, "full"] : key, queryFn: () => read({ data: { matchId, full } }), placeholderData: (prev) => prev, staleTime: 1000, refetchInterval: 15_000, refetchIntervalInBackground: false });
  const client = useQueryClient();
  const [min, setMin] = useState<number>(100);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  // Realtime: one channel per feed, only while the tab is visible; bursts collapse into one refetch.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ch: ReturnType<typeof supabase.channel> | null = null;
    // The new fill goes into the list at once from the realtime row itself (owner 2026-11-24, "instantâneo"); a full
    // reread 1.5 s later reconciles names, tags and aggregation.
    const bump = () => { if (!timer) timer = setTimeout(() => { timer = null; void client.invalidateQueries({ queryKey: key }); }, 1500); };
    const insertNow = (payload: any) => {
      const r = payload?.new;
      if (!r || typeof r.tx_hash !== "string") return;
      client.setQueryData(key, (old: any) => (old ? { ...old, trades: mergeLiveRow(old.trades ?? [], r) } : old));
    };
    const start = () => {
      if (ch || document.visibilityState !== "visible") return;
      ch = supabase.channel(`trades-${matchId ?? "all"}-${Math.random().toString(36).slice(2, 8)}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_fills", ...(matchId ? { filter: `match_id=eq.${matchId}` } : {}) }, (p: any) => { insertNow(p); bump(); })
        .subscribe();
    };
    const stop = () => { if (ch) { void supabase.removeChannel(ch); ch = null; } };
    const onVis = () => (document.visibilityState === "visible" ? (start(), bump()) : stop());
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); stop(); if (timer) clearTimeout(timer); };
  }, [matchId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows seen before this render do not animate again; the first load does not animate at all.
  const seen = useRef<Set<string> | null>(null);
  // Trades at 99¢+ / 1¢- are redemption after the result is known (owner 2026-11-23: "parece que todos compraram por
  // 100¢"): they leave the feed; the money flow and the bettors keep every fill.
  // Market filter (owner 2026-11-23, like the Polymarket "Activity" tab): every market of the match.
  const [market, setMarket] = useState<string>("all");
  // Ended markets stay with their history (owner 2026-11-24): status per market key, from the match's markets.
  const status = useMemo(() => {
    const byCond = new Map((q.data?.markets ?? []).map((m) => [m.condition, m]));
    const out = new Map<string, { ended: boolean; winnerName: string | null; volumeUsd: number | null }>();
    for (const t of q.data?.trades ?? []) {
      const k = marketKey(t.market), m = byCond.get(t.condition);
      if (m && !out.has(k)) out.set(k, m);
    }
    return out;
  }, [q.data]);
  const markets = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of q.data?.trades ?? []) { const k = marketKey(t.market); if (!seen.has(k)) seen.set(k, marketLabel(k)); }
    return [...seen].sort((a, b) => marketOrder(a[0]) - marketOrder(b[0]));
  }, [q.data]);
  const picked = market === "all" ? null : status.get(market) ?? null;
  const trades = useMemo(() => (q.data?.trades ?? []).filter((t) => t.usd >= min && t.price > 0.01 && t.price < 0.99 && (market === "all" || marketKey(t.market) === market)), [q.data, min, market]);
  const visible = useMemo(() => trades.slice(0, shown), [trades, shown]);
  // Trades announced by the exchange before the block (no wallet yet), one match only.
  const confirmedRecent = useMemo(() => (q.data?.trades ?? []).filter((t) => now - t.ts < 60_000).map((t) => ({ token: t.token, size: t.size, ts: t.ts })), [q.data, now]);
  const pending = usePendingTrades(matchId, confirmedRecent).filter((p) => p.usd >= min);
  const fresh = useMemo(() => {
    const s = seen.current;
    const out = new Set<string>();
    if (s) for (const t of trades) if (!s.has(t.id)) out.add(t.id);
    return out;
  }, [trades]);
  useEffect(() => {
    if (!q.data) return;
    const s = seen.current ?? new Set<string>();
    for (const t of q.data.trades) s.add(t.id);
    seen.current = s;
  }, [q.data]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label={title} data-live-trades="">
      <header className="flex flex-wrap items-center gap-2 px-3 pt-3">
        <h2 className="flex items-center gap-2 text-sm font-black"><Activity className="size-4 text-primary" aria-hidden="true" />{title}</h2>
        {q.data?.collectorUp === false ? (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300" title="O coletor em tempo real não responde; as apostas chegam pela API da Polymarket, com uns 4 min de atraso.">Coletor parado · atraso de ~4 min</span>
        ) : <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-red-300">
          <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-70" /><span className="relative inline-flex size-2 rounded-full bg-red-500" /></span>
          Ao vivo
        </span>}
        <select value={market} onChange={(e) => setMarket(e.target.value)} aria-label="Mercado"
          className="ml-auto h-7 max-w-[11rem] rounded-full border border-border bg-background px-2 text-[11px] font-semibold text-foreground">
          <option value="all">Todos os mercados</option>
          {markets.map(([k, l]) => <option key={k} value={k}>{l}{status.get(k)?.ended ? " · encerrado" : ""}</option>)}
        </select>
        <div className="flex gap-1" role="group" aria-label="Valor mínimo">
          {MINS.map((m) => (
            <button key={m} type="button" aria-pressed={min === m} onClick={() => setMin(m)}
              className={"min-h-7 rounded-full border px-2 text-[11px] font-semibold " + (min === m ? "border-primary/60 bg-primary/15 text-foreground" : "border-border text-muted-foreground")}>
              {`US$ ${m.toLocaleString("pt-BR")}+`}
            </button>
          ))}
        </div>
      </header>
      {picked?.ended && (
        <p className="mx-3 mt-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm" data-market-ended="">
          <b>{market.startsWith("MAPA") ? `Mapa ${market.slice(5)} encerrado` : `${marketLabel(market)} · encerrado`}</b>
          {picked.winnerName ? <> · vencedor <b className="text-emerald-300">{picked.winnerName}</b></> : " · aguardando o resultado oficial"}
          <span className="block text-[11px] text-muted-foreground">{picked.volumeUsd != null ? <>Dinheiro que entrou neste mercado: <b className="text-foreground">{usd(picked.volumeUsd)}</b> · </> : null}histórico de quem comprou abaixo</span>
        </p>
      )}
      {q.isLoading ? <p className="px-3 py-4 text-sm text-muted-foreground">Carregando operações…</p>
        : q.isError ? <p className="px-3 py-4 text-sm text-red-300">Não foi possível ler as operações agora; nova tentativa em instantes.</p>
        : !trades.length ? <p className="px-3 py-4 text-sm text-muted-foreground">Nenhuma operação de {usd(min)} ou mais {matchId ? "neste jogo" : "nas últimas 3 horas"}.</p>
        : (
          <ol className={"mt-2 divide-y divide-border/40 overflow-y-auto " + (compact ? "max-h-[420px]" : "max-h-[640px]")}>
            {pending.map((p) => <PendingRow key={p.id} p={p} now={now} />)}
            {visible.map((t) => <TradeRow key={t.id} t={t} now={now} isNew={fresh.has(t.id)} showMatch={!matchId} ended={!!status.get(marketKey(t.market))?.ended} />)}
          </ol>
        )}
      {(trades.length > visible.length || q.data?.partial) && (
        <button type="button" onClick={() => { setShown((n) => n + 100); if (q.data?.partial) setFull(true); }} className="mx-3 mt-1 min-h-8 w-[calc(100%-1.5rem)] rounded-lg border border-border text-xs font-semibold text-muted-foreground hover:text-foreground">
          {trades.length > visible.length ? `Mostrar mais (${trades.length - visible.length}${q.data?.partial ? "+" : ""} restantes)` : "Mostrar o jogo inteiro"}
        </button>
        )}
      <p className="px-3 py-2 text-[10px] text-muted-foreground">Fonte: blockchain (Polygon) via coletor em tempo real, com a API da Polymarket como reserva. Compras de {usd(150)}+ repetidas marcam a carteira como suspeita. Negócios a 99¢+ (resgate depois do resultado) não aparecem. Fato observado, não prova.</p>
    </section>
  );
}

/** A trade the exchange matched, before the block: value, side, price and market; the wallet comes with the block. */
function PendingRow({ p, now }: { p: PendingTrade; now: number }) {
  const buy = p.side === "BUY";
  return (
    <li className={"flex items-center gap-2.5 px-3 py-2 text-sm opacity-90 " + (buy ? "trade-in" : "trade-in-sell")} data-pending-trade="">
      <span aria-hidden="true" className="size-7 shrink-0 animate-pulse rounded-full bg-muted" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 leading-tight">
          <span className="text-muted-foreground">nova aposta:</span>
          <span className={buy ? "text-emerald-300" : "text-red-300"}>{buy ? "compra" : "venda"}</span>
          <b className="text-foreground">{p.outcome}</b>
          <span className="rounded bg-muted px-1.5 py-px text-[10px] font-black uppercase tracking-wide text-muted-foreground">{p.market}</span>
          <span className="text-muted-foreground">a {(p.price * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}¢</span>
        </p>
        <p className="text-[11px] text-amber-300">confirmando na blockchain… (a carteira aparece em ~2 s)</p>
      </div>
      <div className="shrink-0 text-right">
        <p className="font-mono text-sm font-black tabular-nums">{usd(p.usd)}</p>
        <p className="text-[11px] tabular-nums text-muted-foreground">{ago(p.at, now)}</p>
      </div>
    </li>
  );
}

/** "Anterior no mercado · Nova compra · Total após compra" (or the sale), in the row's first line. */
function PositionLine({ t, buy }: { t: Trade; buy: boolean }) {
  return (
    <span className="text-[11px] text-muted-foreground" data-position="">
      Anterior no mercado: <b className="text-foreground">{t.prevUsd != null ? usd(t.prevUsd) : "…"}</b>
      {" · "}{buy ? "Nova compra" : "Venda"}: <b className={buy ? "text-emerald-300" : "text-red-300"}>{usd(t.usd)}</b>
      {" · "}{buy ? "Total após compra" : "Total após venda"}: <b className="text-foreground">{t.totalUsd != null ? usd(t.totalUsd) : "…"}</b>
    </span>
  );
}

function TradeRow({ t, now, isNew, showMatch, ended }: { t: Trade; now: number; isNew: boolean; showMatch: boolean; ended: boolean }) {
  const buy = t.side === "BUY";
  const susp = t.marked;
  const h = hue(t.wallet);
  return (
    <li className={"flex items-center gap-2.5 px-3 py-2 text-sm " + (isNew ? (buy ? "trade-in" : "trade-in-sell") : "") + (susp ? " bg-red-500/[0.06]" : "")}>
      <span aria-hidden="true" className="size-7 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, hsl(${h} 80% 55%), hsl(${(h + 90) % 360} 80% 45%))` }} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 leading-tight">
          <WalletChip address={t.wallet} label={t.alias} />
          <span className={buy ? "text-emerald-300" : "text-red-300"}>{buy ? "comprou" : "vendeu"}</span>
          <b className="text-foreground">{t.outcome ?? "—"}</b>
          <span className={"rounded px-1.5 py-px text-[10px] font-black uppercase tracking-wide " + marketTone(marketKey(t.market))}>{marketChipText(marketKey(t.market))}</span>
          <span className="text-muted-foreground">a {(t.price * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}¢</span>
          {susp && <span className="inline-flex items-center gap-0.5 rounded bg-red-500/20 px-1.5 text-[10px] font-black text-red-300"><Siren className="size-3" aria-hidden="true" />SUSPEITA</span>}
          {/* Owner 2026-11-25: in place of the old "compras altas repetidas" flag, the wallet's position in this outcome. */}
          <PositionLine t={t} buy={buy} />
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          {showMatch && t.match ? <>{t.matchId ? <Link to="/partidas/$matchId" params={{ matchId: t.matchId }} className="hover:underline">{t.match}</Link> : t.match}</> : null}
          {showMatch && t.match ? " · " : ""}<a href={`https://polygonscan.com/tx/${t.tx}`} target="_blank" rel="noopener noreferrer" className="hover:underline">transação ↗</a>
        </p>
      </div>
      {/* Bet the same side by hand, at once, from your own wallet (owner 2026-11-24). */}
      {t.token && t.outcome && !ended && (
        <QuickBet target={{ tokenId: t.token, outcome: t.outcome, market: [t.match, t.market].filter(Boolean).join(" · ") || "Mercado", conditionId: t.condition, price: null }}
          className="shrink-0 rounded-md border border-[#ff1f3d]/50 px-2 py-1 text-[11px] font-black text-[#ff8a9a] hover:bg-[#ff1f3d]/15" label={`Apostar em ${t.outcome}`}>
          Apostar
        </QuickBet>
      )}
      <div className="shrink-0 text-right">
        <p className={"font-mono text-sm font-black tabular-nums " + (t.usd >= 150 ? (buy ? "text-emerald-300" : "text-red-300") : "")}>{usd(t.usd)}</p>
        <p className="text-[11px] tabular-nums text-muted-foreground">{ago(t.ts, now)}</p>
      </div>
    </li>
  );
}
