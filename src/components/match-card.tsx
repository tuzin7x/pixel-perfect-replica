import { Link } from "@tanstack/react-router";
import { Coins, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { effectiveFixtureStatus, pregamePickEligible, scheduleState } from "@/lib/schedule-board";
import { KickoffCountdown } from "@/components/kickoff-countdown";
import { MetricCell, PickCardBody } from "@/components/pick-card";
import { AdaptiveRow } from "@/components/match-row";
import { pickDisplay } from "@/lib/pick-display";
import { formatDecimalOdds, marketCell, modelCell } from "@/lib/board-view";

/**
 * Closed fixture card: the odds-independent pick dominates; below it the
 * recorded model probability and the current market odds sit in separate
 * cells. Evidence, history and explanations live only in the match page.
 */
export function MatchCard({
  match,
  tz,
  insight,
  insightLoading,
  quote,
  highlight,
  layout = "card",
}: {
  match: MatchRow;
  tz: string;
  insight?: PregameInsight | undefined;
  insightLoading?: boolean | undefined;
  /** Display-only market price; never an input to the pick. */
  quote?: QuoteResult | undefined;
  highlight?: boolean | undefined;
  layout?: "card" | "row" | "schedule";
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
  const model = modelCell(insight?.assessment, eligible ? pick.side : null);
  const market = marketCell(quote, match.id, now);
  const pickPending = !eligible
    ? "Partida fora da janela de palpite"
    : !insight
      ? insightLoading
        ? "Analisando histórico…"
        : "Análise indisponível"
      : null;
  const ariaLabel =
    "Ver análise de " +
    t1 +
    " contra " +
    t2 +
    (eligible && pickName ? ". Palpite: " + pickName : "");

  if (layout !== "card") {
    const compact = layout === "schedule";
    const time = match.scheduled_at
      ? new Intl.DateTimeFormat("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: tz,
        }).format(new Date(match.scheduled_at))
      : "--:--";
    const sc = isLive ? matchSeriesScore(match, now) : null;
    const open =
      fixtureStatus === "upcoming" &&
      match.status === "upcoming" &&
      Number.isFinite(kickoff) &&
      kickoff - now > 5 * 60_000 &&
      Boolean(match.team1_id && match.team2_id);
    return (
      <AdaptiveRow
        variant={compact ? "schedule" : "live"}
        time={time}
        tournament={match.tournament?.name ?? "Torneio não informado"}
        stage={match.stage}
        format={match.format}
        live={isLive}
        highlight={highlight}
        badges={
          <>
            {isLive && (
              <Badge variant="danger" className="text-[10px]">
                <Radio className="mr-1 size-3" />
                AO VIVO
              </Badge>
            )}
            {effectiveStatus === "unconfirmed" && (
              <Badge variant="warning" className="text-[10px]">
                A CONFIRMAR
              </Badge>
            )}
            {schedule === "rescheduled" && (
              <Badge variant="info" className="text-[10px]">
                REAGENDADA
              </Badge>
            )}
            {schedule === "verifying" && (
              <Badge variant="warning" className="text-[10px]">
                EM VERIFICAÇÃO
              </Badge>
            )}
            {schedule === "tbd" && (
              <Badge variant="warning" className="text-[10px]">
                ADIADA
              </Badge>
            )}
          </>
        }
        team1={{ name: t1, logo: match.team1?.logo_url }}
        team2={{ name: t2, logo: match.team2?.logo_url }}
        score={sc && sc !== "vs" ? String(sc).replace(/\s*:\s*/, " – ") : null}
        when={schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}
        timer={
          fixtureStatus === "upcoming" && schedule !== "tbd" ? (
            <KickoffCountdown kickoff={match.scheduled_at} />
          ) : null
        }
        pickName={eligible ? pickName : null}
        pickTier={pick.tier}
        pickLabel={pick.label}
        pickLevel={pick.level}
        pickCaption={isLive ? "pré-jogo congelado" : started ? "pré-jogo" : undefined}
        pickPending={pickPending}
        modelPct={
          model.kind === "percent"
            ? model.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
            : null
        }
        modelHint="Probabilidade registrada pelo modelo para o time do palpite. Não usa odds."
        odds={
          market.kind === "odds"
            ? [
                {
                  name: t1,
                  odd: formatDecimalOdds(market.odds1),
                  picked: eligible && pick.side === "team1",
                },
                {
                  name: t2,
                  odd: formatDecimalOdds(market.odds2),
                  picked: eligible && pick.side === "team2",
                },
              ]
            : null
        }
        oddsLabel={market.kind === "odds" ? "" : market.label}
        overlay={
          <Link
            to="/partidas/$matchId"
            params={{ matchId: match.id }}
            aria-label={ariaLabel}
            className="absolute inset-0 z-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          />
        }
        action={
          open ? (
            <Link
              to="/partidas/$matchId"
              params={{ matchId: match.id }}
              hash="arena-pick-title"
              aria-label={"Fazer palpite virtual em " + t1 + " contra " + t2}
              className={
                compact
                  ? "inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary/15 px-3 font-display text-xs font-bold text-primary ring-1 ring-primary/40 hover:bg-primary hover:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                  : "inline-flex min-h-11 flex-col items-center justify-center rounded-lg bg-primary px-4 py-1.5 text-center text-primary-foreground shadow-glow transition-transform hover:-translate-y-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              }
            >
              <span className="font-display text-sm font-bold leading-tight">
                {compact ? "Palpitar" : "Fazer palpite"}
              </span>
              {!compact && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium opacity-85">
                  <Coins className="size-3" aria-hidden="true" />
                  Coins virtuais
                </span>
              )}
            </Link>
          ) : (
            <Link
              to="/partidas/$matchId"
              params={{ matchId: match.id }}
              tabIndex={-1}
              aria-hidden="true"
              className={
                compact
                  ? "inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold text-muted-foreground"
                  : "inline-flex min-h-10 items-center rounded-lg border border-border/70 px-4 text-xs font-semibold text-muted-foreground hover:text-foreground"
              }
            >
              {isLive ? "Acompanhar" : "Ver ficha"}
            </Link>
          )
        }
      />
    );
  }

  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      aria-label={
        "Ver análise de " +
        t1 +
        " contra " +
        t2 +
        (eligible && pickName ? ". Palpite: " + pickName : "")
      }
      className={
        "group block h-full rounded-lg " +
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      }
    >
      <PickCardBody
        tournament={match.tournament?.name ?? "Torneio não informado"}
        stage={match.stage}
        format={match.format}
        highlight={highlight}
        badges={
          <>
            {isLive && (
              <Badge variant="danger" className="text-[9px]">
                <Radio className="mr-1 size-3" />
                AO VIVO
              </Badge>
            )}
            {effectiveStatus === "unconfirmed" && (
              <Badge variant="warning" className="text-[9px]">
                A CONFIRMAR
              </Badge>
            )}
            {schedule === "rescheduled" && (
              <Badge variant="info" className="text-[9px]">
                REAGENDADA
              </Badge>
            )}
            {schedule === "verifying" && (
              <Badge variant="warning" className="text-[9px]">
                EM VERIFICAÇÃO
              </Badge>
            )}
            {schedule === "tbd" && (
              <Badge variant="warning" className="text-[9px]">
                ADIADA
              </Badge>
            )}
          </>
        }
        team1={{ name: t1, logo: match.team1?.logo_url }}
        team2={{ name: t2, logo: match.team2?.logo_url }}
        center={isLive ? matchSeriesScore(match, now) : "vs"}
        pickName={eligible ? pickName : null}
        pickTier={pick.tier}
        pickLabel={pick.label}
        pickLevel={pick.level}
        pickCaption={isLive ? "pré-jogo congelado" : started ? "pré-jogo" : undefined}
        pickPending={
          !eligible
            ? "Partida fora da janela de palpite"
            : !insight
              ? insightLoading
                ? "Analisando histórico…"
                : "Análise indisponível"
              : null
        }
        metrics={
          <>
            <MetricCell
              label="Modelo · prob."
              tone={model.kind === "percent" ? "default" : "muted"}
              value={
                model.kind === "percent"
                  ? model.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
                  : model.label
              }
              hint={
                model.kind === "percent"
                  ? "Probabilidade registrada pelo modelo para o time do palpite. Não usa odds."
                  : model.hint
              }
            />
            <MetricCell
              label="Mercado · odd"
              tone={market.kind === "odds" ? "default" : "muted"}
              value={
                market.kind === "odds" ? (
                  <span className="grid gap-px">
                    {(
                      [
                        [t1, market.odds1, pick.side === "team1"],
                        [t2, market.odds2, pick.side === "team2"],
                      ] as const
                    ).map(([n, o, picked]) => (
                      <span key={n} className="flex min-w-0 items-baseline justify-between gap-2">
                        <span
                          className={
                            "min-w-0 truncate font-sans text-[10px] " +
                            (picked && eligible ? "text-pick" : "text-muted-foreground")
                          }
                        >
                          {n}
                        </span>
                        <span>{formatDecimalOdds(o)}</span>
                      </span>
                    ))}
                  </span>
                ) : (
                  market.label
                )
              }
              hint={
                market.kind === "odds"
                  ? "Odd decimal pelo melhor preço de compra (ask) na Polymarket CLOB, sem taxas. Não entra no modelo."
                  : "Sem cotação negociável e atual para este jogo; nenhuma odd é presumida."
              }
            />
          </>
        }
        when={schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}
        timer={
          fixtureStatus === "upcoming" && schedule !== "tbd" ? (
            <KickoffCountdown kickoff={match.scheduled_at} />
          ) : null
        }
      />
    </Link>
  );
}
