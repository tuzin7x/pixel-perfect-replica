import { useEffect, useSyncExternalStore } from "react";

/** The match whose page is open (set by the match page), read by the floating bot chat without a provider. */
let pageMatch: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function useBotChatTarget(matchId: string | null) {
  useEffect(() => {
    pageMatch = matchId; emit();
    return () => { if (pageMatch === matchId) { pageMatch = null; emit(); } };
  }, [matchId]);
}

export const usePageMatch = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => pageMatch, () => null);
