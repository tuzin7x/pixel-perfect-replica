import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMatchBetMarkets } from "@/lib/bet-markets.functions";

/**
 * Trades BEFORE the block (owner 2026-11-25, "instantâneo"): the public CLOB market channel announces each match of
 * orders (`last_trade_price`) 0,4-1,2 s before the Polygon block, ~2 s before the on-chain fill reaches the site. It
 * carries no wallet, so the row shows value, side, price and market as "confirmando…" and leaves the list when the
 * on-chain fill of the same token and size arrives (or after 20 s). Display only: never stored, never an alert input.
 */
export interface PendingTrade { id: string; token: string; outcome: string; market: string; side: "BUY" | "SELL"; size: number; price: number; usd: number; at: number }

/** Pure: pending rows still waiting for their on-chain fill (same token, size within 3 %, within 30 s). */
export function stillPending(pending: PendingTrade[], confirmed: { token: string; size: number; ts: number }[], now: number): PendingTrade[] {
  return pending.filter((p) => now - p.at < 20_000 && !confirmed.some((c) => c.token === p.token && Math.abs(c.ts - p.at) < 30_000 && Math.abs(c.size - p.size) <= Math.max(0.05, p.size * 0.03)));
}

export function usePendingTrades(matchId: string | null, confirmed: { token: string; size: number; ts: number }[]): PendingTrade[] {
  const read = useServerFn(getMatchBetMarkets);
  const markets = useQuery({ queryKey: ["bet-markets", matchId], queryFn: () => read({ data: { matchId: matchId! } }), enabled: !!matchId, staleTime: 60_000, meta: { persist: false } });
  const tokens = useMemo(() => {
    const m = new Map<string, { outcome: string; market: string }>();
    for (const mk of markets.data ?? []) for (const o of mk.outcomes) m.set(o.tokenId, { outcome: o.name, market: mk.label });
    return m;
  }, [markets.data]);
  const key = [...tokens.keys()].sort().join(",");
  const [pending, setPending] = useState<PendingTrade[]>([]);
  useEffect(() => {
    if (!key || typeof window === "undefined" || typeof WebSocket === "undefined") return;
    let ws: WebSocket | null = null, ping: ReturnType<typeof setInterval> | null = null, retry: ReturnType<typeof setTimeout> | null = null, stopped = false;
    const open = () => {
      if (stopped || document.visibilityState === "hidden") return;
      const sock = new WebSocket("wss://ws-subscriptions-clob.polymarket.com/ws/market");
      ws = sock;
      sock.onopen = () => {
        sock.send(JSON.stringify({ type: "market", assets_ids: key.split(","), custom_feature_enabled: true }));
        ping = setInterval(() => { if (sock.readyState === WebSocket.OPEN) sock.send("PING"); }, 10_000);
      };
      sock.onmessage = (ev: MessageEvent) => {
        if (typeof ev.data !== "string" || ev.data === "PONG") return;
        let v: unknown; try { v = JSON.parse(ev.data); } catch { return; }
        const now = Date.now();
        const add: PendingTrade[] = [];
        for (const x of (Array.isArray(v) ? v : [v]) as any[]) {
          if (x?.event_type !== "last_trade_price") continue;
          const t = tokens.get(String(x.asset_id));
          const size = Number(x.size), price = Number(x.price);
          if (!t || !(size > 0) || !(price > 0 && price < 1)) continue;
          add.push({ id: `p:${x.asset_id}:${x.timestamp ?? now}:${size}`, token: String(x.asset_id), outcome: t.outcome, market: t.market,
            side: String(x.side).toUpperCase() === "SELL" ? "SELL" : "BUY", size, price, usd: size * price, at: now });
        }
        if (add.length) setPending((p) => [...add, ...p.filter((y) => now - y.at < 20_000)].slice(0, 50));
      };
      sock.onclose = () => { if (ping) clearInterval(ping); ping = null; if (!stopped) retry = setTimeout(open, 3000); };
      sock.onerror = () => { try { sock.close(); } catch { /* closed */ } };
    };
    const onVis = () => { if (document.visibilityState === "visible" && (!ws || ws.readyState > 1)) open(); };
    open();
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped = true; document.removeEventListener("visibilitychange", onVis); if (retry) clearTimeout(retry); if (ping) clearInterval(ping); try { ws?.close(); } catch { /* closed */ } };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Expire / drop confirmed rows every second.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!pending.length) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [pending.length]);
  return useMemo(() => stillPending(pending, confirmed, now), [pending, confirmed, now]);
}
