import { useEffect, useRef, useState } from "react";
import { useNotifications } from "@/lib/use-social";

const KEY = "7x-browser-alerts-v1";
const SYSTEM_NOTICES_ONLY_BIG_BETS = true;

export function browserAlertsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}
export function browserAlertsEnabled(): boolean {
  try { return browserAlertsSupported() && Notification.permission === "granted" && localStorage.getItem(KEY) === "1"; } catch { return false; }
}

/** Shows a system notification for each NEW in-app notification (strong
 * picks, results, platform notices) while the site is open in another tab
 * or minimised. Opt-in per browser; nothing is sent when the site is closed. */
export function useBrowserAlerts() {
  const q = useNotifications();
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const items = q.data?.items ?? [];
    if (!q.data?.available) return;
    if (seen.current === null) { seen.current = new Set(items.map((i: any) => i.id)); return; }
    const fresh = items.filter((i: any) => !seen.current!.has(i.id) && !i.readAt);
    for (const i of items) seen.current.add(i.id);
    // Owner 2026-11-25: Windows notifications are only for bets of US$ 1,000+ (use-big-bet-alerts); in-app notices stay in the bell.
    if (!fresh.length || !browserAlertsEnabled() || document.visibilityState === "visible" || SYSTEM_NOTICES_ONLY_BIG_BETS) return;
    for (const i of fresh.slice(0, 3)) {
      try {
        const n = new Notification(i.title ?? "7x Intelligence", { body: i.body ?? "", icon: "/favicon.ico", tag: i.id });
        n.onclick = () => { window.focus(); if (i.link) window.location.assign(i.link); n.close(); };
      } catch { /* some browsers only allow notifications from a service worker */ }
    }
  }, [q.data]);
}

/** Opt-in toggle state for the settings page. */
export function useBrowserAlertsToggle() {
  const [enabled, setEnabled] = useState(false);
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => { setEnabled(browserAlertsEnabled()); if (browserAlertsSupported()) setPerm(Notification.permission); }, []);
  const toggle = async () => {
    if (!browserAlertsSupported()) return;
    if (enabled) { try { localStorage.setItem(KEY, "0"); } catch { /* ignore */ } setEnabled(false); return; }
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setPerm(p);
    if (p === "granted") {
      try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ }
      setEnabled(true);
      try { new Notification("Avisos do 7x ativados", { body: "Você será avisado de apostas de US$ 1.000+, carteiras elite e contas novas enquanto o site estiver aberto.", icon: "/favicon.ico" }); } catch { /* ignore */ }
    }
  };
  return { supported: browserAlertsSupported(), enabled, perm, toggle };
}
