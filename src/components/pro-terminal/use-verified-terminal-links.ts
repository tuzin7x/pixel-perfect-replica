import { skipToken, useQuery } from "@tanstack/react-query";
import { terminalKeys } from "@/lib/pro-terminal-view";
import type { verifyTerminalMarketLinks } from "@/lib/terminal-market-links";

export type TerminalLinkReport = ReturnType<typeof verifyTerminalMarketLinks>;
/** Only the explicit verification button populates this cache. */
export function useVerifiedTerminalLinks() {
  return useQuery<TerminalLinkReport>({
    queryKey: terminalKeys.verifiedLinks,
    queryFn: skipToken,
    meta: { persist: false },
  }).data;
}
