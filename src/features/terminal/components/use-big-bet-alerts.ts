import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getLiveTrades } from "@/lib/integrity-monitor.functions";
import { browserAlertsEnabled } from "@/lib/use-browser-alerts";
import { marketChip } from "@/features/terminal/lib/terminal-friendly-copy";
import { bigBetsToNotify, bigBetText } from "@/features/terminal/lib/big-bet-alerts";

/**
 * Windows notification (owner 2026-11-25) for each bet of US$ 1,000+, elite wallet or new account in a live or upcoming
 * match, while the site is open (any tab, minimised included) and only when "Avisos no Windows" is on in Ajustes. Staff only (the trades are
 * admin-read). Reads the same feed as "Operações ao vivo" every 5 s.
 */
export function useBigBetAlerts(isStaff: boolean) {
  const read = useServerFn(getLiveTrades);
  const on = isStaff && typeof window !== "undefined" && browserAlertsEnabled();
  const q = useQuery({ queryKey: ["integrity", "trades", "all"], queryFn: () => read({ data: { matchId: null } }), enabled: on,
    refetchInterval: on ? 5_000 : false, refetchIntervalInBackground: true, staleTime: 1000, meta: { persist: false } });
  // What happened before the page opened is history; only movements from then on become notices.
  const since = useRef(Date.now() - 30_000);
  const notified = useRef(new Set<string>());
  useEffect(() => {
    const trades = q.data?.trades;
    if (!trades || !browserAlertsEnabled()) return;
    const now = Date.now();
    const fresh = bigBetsToNotify(trades, notified.current, since.current, now);
    for (const t of fresh) {
      notified.current.add(t.id);
      const { title, body } = bigBetText(t, t.market ? marketChip(t.market) : "", now);
      try {
        const n = new Notification(title, { body, icon: "/favicon.ico", tag: "bet:" + t.id });
        n.onclick = () => { window.focus(); if (t.matchId) window.location.assign(`/partidas/${t.matchId}`); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  }, [q.data]);
}
