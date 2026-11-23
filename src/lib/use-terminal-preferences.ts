import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentUserQuery } from "./queries";
import { DEFAULT_TZ } from "./format";
import { DEFAULT_LARGE_TRADE_USD, normalizeLargeTradeThreshold } from "@/features/terminal/lib/terminal-large-movements";

export type TerminalPreferences = {
  autoRefresh: boolean;
  intervalMs: number;
  minScore: number;
  minTradeUsd: number;
};
export const DEFAULT_TERMINAL_PREFERENCES: TerminalPreferences = {
  autoRefresh: true,
  intervalMs: 60_000,
  minScore: 0,
  minTradeUsd: DEFAULT_LARGE_TRADE_USD,
};
const storageKey = (id: string) => `7x-terminal-preferences-v1:${id}`;

export function normalizeTerminalPreferences(raw: unknown): TerminalPreferences {
  const x = raw && typeof raw === "object" ? (raw as Partial<TerminalPreferences>) : {};
  return {
    autoRefresh: typeof x.autoRefresh === "boolean" ? x.autoRefresh : true,
    intervalMs: [30_000, 60_000, 120_000].includes(x.intervalMs as number) ? x.intervalMs! : 60_000,
    minScore: [0, 50, 65, 80].includes(x.minScore as number) ? x.minScore! : 0,
    minTradeUsd: normalizeLargeTradeThreshold(x.minTradeUsd),
  };
}

/** Viewer preferences only. These switches never claim to control the server collector. */
export function useTerminalPreferences() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const client = useQueryClient();
  const me = useQuery(currentUserQuery).data;
  const id = me?.id;
  const key = ["pro-terminal", "preferences", id ?? "anonymous"] as const;
  const query = useQuery({
    queryKey: key,
    enabled: !!id && mounted,
    staleTime: Infinity,
    queryFn: () => {
      try {
        const storage = typeof localStorage !== "undefined" ? localStorage : null;
        return normalizeTerminalPreferences(
          storage
            ? JSON.parse(storage.getItem(storageKey(id!)) ?? "null")
            : null,
        );
      } catch {
        return DEFAULT_TERMINAL_PREFERENCES;
      }
    },
  });
  useEffect(() => {
    if (!id) return;
    const reload = (event: StorageEvent) => {
      if (event.key == null || event.key === storageKey(id))
        void client.invalidateQueries({ queryKey: ["pro-terminal", "preferences", id] });
    };
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [client, id]);
  const preferences = query.data ?? DEFAULT_TERMINAL_PREFERENCES;
  return {
    preferences,
    polling: preferences.autoRefresh ? preferences.intervalMs : (false as const),
    timezone: me?.profile?.timezone ?? DEFAULT_TZ,
    isAdmin: me?.isAdmin === true,
    save: (value: TerminalPreferences) => {
      if (!id) throw new Error("Entre na sua conta para salvar as preferências.");
      const next = normalizeTerminalPreferences(value);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(storageKey(id), JSON.stringify(next));
      }
      client.setQueryData(["pro-terminal", "preferences", id], next);
    },
  };
}
