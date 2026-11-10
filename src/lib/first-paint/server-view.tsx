/**
 * Server only (imported dynamically by ./prepare.server.ts, never by browser code): the REAL
 * page components, rendered on the server with the request's seeded query cache. Same
 * components, same pure rules (schedule-board sections, pickDisplay / board-view values, the
 * frozen ledger pick) as in the browser; only what the visitor's own RLS reads returned is in
 * the cache, so everything else renders its normal loading state.
 */
import { Dashboard } from "@/components/painel-dashboard";
import { MatchPageView } from "@/components/match-page";
import type { FirstPaintTarget } from "./cookie";

export function FirstPaintView({ target }: { target: FirstPaintTarget }) {
  return target.kind === "painel" ? <Dashboard /> : <MatchPageView matchId={target.matchId} />;
}
