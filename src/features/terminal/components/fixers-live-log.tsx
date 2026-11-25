import { usePolymarketLiveQuotes } from "@/lib/polymarket/use-live-odds";
import { MatchLiveStatus } from "@/components/match-live-status";

/** Fixers analysis (owner 2026-11-25): the same live score + Live Log as the match page, while the series is live. */
export function FixersLiveLog({ matchId, teamA, teamB, timezone }: { matchId: string; teamA: string; teamB: string; timezone: string }) {
  const { query } = usePolymarketLiveQuotes();
  const quote = query.data?.quotes[matchId];
  if (!quote) return null;
  return <MatchLiveStatus key={matchId} quote={quote} withLog team1={teamA} team2={teamB} tz={timezone} />;
}
