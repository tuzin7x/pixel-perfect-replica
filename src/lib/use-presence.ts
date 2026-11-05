import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { pingPresence } from "@/lib/presence.functions";
import { PRESENCE_PING_MS } from "@/lib/social/presence";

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
