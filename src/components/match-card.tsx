import { Link } from "@tanstack/react-router";
import { Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { effectiveFixtureStatus, pregamePickEligible, scheduleState } from "@/lib/schedule-board";
import { KickoffCountdown } from "@/components/kickoff-countdown";
import { PickCardBody } from "@/components/pick-card";
import { pickDisplay } from "@/lib/pick-display";

/**
 * Closed fixture card: the odds-independent pick is the dominant element.
 * Odds, evidence, history and explanations live only in the match page.
 */
export function MatchCard({ match, tz, insight, highlight }: {
  match: MatchRow; tz: string; insight?: PregameInsight | undefined;
  /** Kept for callers; prices are shown only inside the match page. */
  quote?: QuoteResult | undefined;
  highlight?: boolean | undefined;
}) {
  const now = Date.now();
  const t1 = match.team1?.name ?? "A definir";
  const t2 = match.team2?.name ?? "A definir";
  const effectiveStatus = displayMatchStatus(match, now);
  const schedule = scheduleState(match, now);
  const fixtureStatus = effectiveFixtureStatus(match, now);
  const isLive = effectiveStatus === "live";
  const pick = pickDisplay(insight?.assessment);
  const pickName = pick.side === "team1" ? t1 : pick.side === "team2" ? t2 : null;
  // Status labels the card; it never erases a pre-game pick (frozen at kickoff).
  const eligible = pregamePickEligible(match, now);
  const kickoff = match.scheduled_at ? Date.parse(match.scheduled_at) : NaN;
  const started = isLive || (Number.isFinite(kickoff) && kickoff <= now);

  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      aria-label={"Ver análise de " + t1 + " contra " + t2 + (pickName ? ". Palpite: " + pickName : "")}
      className="group block h-full rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <PickCardBody
        tournament={match.tournament?.name ?? "Torneio não informado"}
        format={match.format}
        highlight={highlight}
        badges={<>
          {isLive && <Badge variant="danger" className="text-[9px]"><Radio className="mr-1 size-3" />AO VIVO</Badge>}
          {effectiveStatus === "unconfirmed" && <Badge variant="warning" className="text-[9px]">A CONFIRMAR</Badge>}
          {schedule === "rescheduled" && <Badge variant="info" className="text-[9px]">REAGENDADA</Badge>}
          {schedule === "verifying" && <Badge variant="warning" className="text-[9px]">EM VERIFICAÇÃO</Badge>}
          {schedule === "tbd" && <Badge variant="warning" className="text-[9px]">ADIADA</Badge>}
        </>}
        team1={{ name: t1, logo: match.team1?.logo_url }}
        team2={{ name: t2, logo: match.team2?.logo_url }}
        center={isLive ? matchSeriesScore(match, now) : "vs"}
        pickName={eligible ? pickName : null}
        pickTier={pick.tier}
        pickLabel={pick.label}
        pickLevel={pick.level}
        pickCaption={isLive ? "pré-jogo congelado" : started ? "pré-jogo" : undefined}
        pickPending={!eligible ? "Partida fora da janela de palpite" : !insight ? "Análise indisponível" : null}
        when={schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}
        timer={fixtureStatus === "upcoming" && schedule !== "tbd" ? <KickoffCountdown kickoff={match.scheduled_at} /> : null}
      />
    </Link>
  );
}
