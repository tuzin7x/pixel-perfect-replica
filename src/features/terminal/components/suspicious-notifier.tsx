import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { getAlerts } from "@/lib/alerts.functions";

/**
 * While any Fixers page is open: a toast (and a browser notification, when allowed) each time a suspicious
 * wallet enters, adds, leaves or switches side in a match (alerts with key "wme:"). Shares the ["alerts"] cache.
 */
export function SuspiciousWalletNotifier() {
  const read = useServerFn(getAlerts);
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["alerts"], queryFn: () => read(), staleTime: 30_000, refetchInterval: 60_000, refetchIntervalInBackground: false, meta: { persist: false } });
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const items = (q.data?.items ?? []).filter((i) => i.key.startsWith("wme:"));
    const keys = new Set(items.map((i) => i.key));
    if (seen.current) {
      const fresh = items.filter((i) => !i.read && !seen.current!.has(i.key)).slice(0, 5);
      for (const i of fresh) {
        const go = () => i.link && void navigate(i.link as never);
        toast.warning(i.title, { description: i.detail, duration: 15_000, action: i.link ? { label: "Abrir", onClick: go } : undefined });
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try { new Notification(i.title, { body: i.detail, tag: i.key }); } catch { /* blocked by the browser */ }
        }
      }
    }
    seen.current = keys;
  }, [q.data, navigate]);
  return null;
}
