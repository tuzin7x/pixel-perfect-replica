import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { pingPresence } from "@/lib/presence.functions";
import { PRESENCE_PING_MS } from "@/lib/social/presence";
import { recordPageView } from "@/lib/page-views.functions";
import { normalizePagePath } from "@/lib/page-views";

/** Pings presence every minute while the tab is visible (and on return to it). */
export function usePresenceHeartbeat(enabled: boolean) {
  const ping = useServerFn(pingPresence);
  useEffect(() => {
    if (!enabled) return;
    const beat = () => { if (document.visibilityState === "visible") void ping().catch(() => {}); };
    beat();
    const t = setInterval(beat, PRESENCE_PING_MS);
    document.addEventListener("visibilitychange", beat);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", beat); };
  }, [enabled, ping]);
}

/** Counts each page opened (owner 2026-11-25): one call per path change, off the critical path, errors ignored. */
export function usePageViewCount(enabled: boolean, pathname: string) {
  const record = useServerFn(recordPageView);
  useEffect(() => {
    const path = normalizePagePath(pathname);
    if (!enabled || !path) return;
    const t = setTimeout(() => { void record({ data: { path } }).catch(() => {}); }, 1500);
    return () => clearTimeout(t);
  }, [enabled, pathname, record]);
}
