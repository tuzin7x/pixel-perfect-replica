import { skipToken, useQuery } from "@tanstack/react-query";
import { terminalKeys } from "@/lib/pro-terminal-view";
import type { ConditionLink, verifyTerminalMarketLinks } from "@/lib/terminal-market-links";

export type TerminalLinkReport = ReturnType<typeof verifyTerminalMarketLinks>;
/** Only the explicit verification button populates this cache. */
export function useVerifiedTerminalLinks() {
  return useQuery<TerminalLinkReport>({
    queryKey: terminalKeys.verifiedLinks,
    queryFn: skipToken,
    meta: { persist: false },
  }).data;
}

export type TerminalInspectedLink = ConditionLink & {
  marketUrl: string;
  match?: {
    id: string;
    team1_name: string;
    team2_name: string;
    status: string;
    scheduled_at: string | null;
    format: string | null;
  };
};

/** Proof from explicit market or fixture inspection, including historical markets. */
export function useTerminalInspectedLinks() {
  return useQuery<TerminalInspectedLink[]>({
    queryKey: terminalKeys.inspectedLinks,
    queryFn: skipToken,
    meta: { persist: false },
  }).data;
}
