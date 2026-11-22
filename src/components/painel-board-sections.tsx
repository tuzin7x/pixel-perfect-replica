import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarClock, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TeamLogo } from "@/components/pick-card";
import { BoardMatchCard as MatchCard } from "@/components/match-card";
import { CatalogMatchCard } from "@/components/polymarket-extra-catalog";
import { useProgressiveRows } from "@/lib/progressive-rows";
import { firstPageLoad } from "@/lib/first-paint/holder";
import { dayKey, formatDateTime } from "@/lib/format";
import type { MatchRow, ClosedMatchRow } from "@/lib/queries";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import type { CatalogGameAnalysis } from "@/lib/polymarket-catalog-analyses.functions";
import type { LineOpen } from "@/lib/line-open";
import type { BoardItem } from "./painel-dashboard";

/** Presentation-only sections extracted from painel-dashboard; no pick/WinRate rules. */

export function ChipGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={
            "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors " +
            (value === o.value
              ? "border-primary/70 bg-primary/15 text-primary"
              : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground")
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SectionHead({
  title,
  eyebrow,
  icon,
  count,
}: {
  title: string;
  eyebrow: string;
  icon?: ReactNode;
  count: number;
}) {
  return (
    <div className="flex items-end justify-between gap-2 px-0.5 pb-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-surface text-primary [&_svg]:size-4">
          {icon ?? <CalendarClock aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {eyebrow}
          </p>
          <h2 className="truncate font-display text-lg font-bold">{title}</h2>
        </div>
      </div>
      <span className="shrink-0 rounded-lg bg-surface px-2 py-1 font-mono text-xs tabular-nums text-muted-foreground">
        {count}
      </span>
    </div>
  );
}

export function MatchSection({
  title,
  eyebrow,
  items,
  tz,
  empty,
  insights,
  odds,
  insightLoading,
  live,
  clock,
  myPicks,
  lineOpen,
}: {
  title: string;
  eyebrow: string;
  items: MatchRow[];
  tz: string;
  empty: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  insightLoading?: boolean;
  live?: boolean;
  clock: number | null;
  myPicks: Map<string, string>;
  lineOpen: Record<string, LineOpen>;
}) {
  return (
    <section aria-label={title}>
      <SectionHead
        title={title}
        eyebrow={eyebrow}
        count={items.length}
        icon={
          live ? (
            <span className="size-2 rounded-full bg-destructive" aria-hidden="true" />
          ) : undefined
        }
      />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((m) => (
            <li key={m.id} className="cv-card">
              <MatchCard
                match={m}
                tz={tz}
                insight={insights.get(m.id)}
                quote={odds[m.id]}
                insightLoading={insightLoading}
                layout="row"
                clock={clock}
                myPickName={myPicks.get(m.id)}
                lineOpen={lineOpen[m.id]}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BoardSection({
  title,
  eyebrow,
  icon,
  items,
  total,
  tz,
  empty,
  insights,
  odds,
  analyses,
  researchLoading,
  researchError,
  highlight,
  insightLoading,
  clock,
  myPicks,
  lineOpen,
}: {
  clock: number | null;
  myPicks: Map<string, string>;
  lineOpen: Record<string, LineOpen>;
  insightLoading?: boolean;
  highlight?: boolean | undefined;
  title: string;
  eyebrow: string;
  icon?: ReactNode;
  items: BoardItem[];
  total?: number;
  tz: string;
  empty: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  analyses: Record<string, CatalogGameAnalysis>;
  researchLoading: boolean;
  researchError: boolean;
}) {
  return (
    <section aria-label={title}>
      <SectionHead title={title} eyebrow={eyebrow} icon={icon} count={total ?? items.length} />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((i) => (
            <li key={i.key} className="cv-card">
              {i.kind === "fixture" ? (
                <MatchCard
                  match={i.match}
                  tz={tz}
                  insight={insights.get(i.match.id)}
                  quote={odds[i.match.id]}
                  highlight={highlight}
                  insightLoading={insightLoading}
                  layout="row"
                  clock={clock}
                  myPickName={myPicks.get(i.match.id)}
                  lineOpen={lineOpen[i.match.id]}
                />
              ) : (
                <CatalogMatchCard
                  game={i.game}
                  report={analyses[i.game.marketId]}
                  loading={researchLoading}
                  researchError={researchError}
                  tz={tz}
                  layout="row"
                  clock={clock}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function dayLabel(key: string, tz: string, now: number): string {
  const today = dayKey(new Date(now).toISOString(), tz);
  const tomorrow = dayKey(new Date(now + 86400_000).toISOString(), tz);
  if (key === today) return "Hoje";
  if (key === tomorrow) return "Amanhã";
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(key + "T12:00:00Z"));
}

/** Upcoming agenda: day-grouped, lighter schedule lines (live games use the HUD cards).
 * Exported for its test only (painel-schedule.test.tsx: progressive only on the first page load). */
export function UpcomingSchedule({
  items,
  total,
  soonKeys,
  tz,
  insights,
  odds,
  insightLoading,
  analyses,
  researchLoading,
  researchError,
  filtersActive,
  onClear,
  showAll,
  onToggleAll,
  clock,
  myPicks,
  lineOpen,
}: {
  clock: number | null;
  myPicks: Map<string, string>;
  lineOpen: Record<string, LineOpen>;
  items: BoardItem[];
  total: number;
  soonKeys: Set<string>;
  tz: string;
  insights: Map<string, PregameInsight>;
  odds: Record<string, QuoteResult>;
  insightLoading?: boolean;
  analyses: Record<string, CatalogGameAnalysis>;
  researchLoading: boolean;
  researchError: boolean;
  filtersActive: boolean;
  onClear: () => void;
  showAll: boolean;
  onToggleAll: () => void;
}) {
  // The first screen (and the server-rendered first paint) draws a few rows; the rest of the
  // list follows a few rows per turn, so neither the render nor the commit of 60 rows is one
  // long task on a phone (lib/progressive-rows.ts). Counts always use `items`. Only while the
  // document's first page loads: after a navigation (back from a match, a tab of the board) the
  // whole list is drawn at once, as before, so the scroll position is restored over all of it.
  const renderLimit = useProgressiveRows(items.length, firstPageLoad());
  const now = Date.now();
  const groups = new Map<string, BoardItem[]>();
  for (const i of items) {
    const iso = i.kind === "fixture" ? i.match.scheduled_at : i.game.gameStartTime;
    const k = iso ? dayKey(iso, tz) : "sem-data";
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  if (items.length === 0)
    return (
      <EmptyState
        title={
          filtersActive
            ? "Nenhuma partida futura corresponde aos filtros"
            : "Nenhuma partida futura registrada"
        }
        action={
          filtersActive ? (
            <button
              type="button"
              onClick={onClear}
              className="rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-accent"
            >
              Limpar filtros
            </button>
          ) : undefined
        }
      />
    );
  return (
    <section aria-label="Próximas partidas" className="space-y-4">
      {/* The active tab already says "Próximas (n)": on phones the header only costs height. */}
      <div className="hidden md:block">
        <SectionHead
          title="Próximas partidas"
          eyebrow="Agenda oficial · horário no seu fuso"
          count={total}
        />
      </div>
      {[...groups.entries()].map(([k, list], gi, all) => {
        // Rows before this day group; a group starting beyond the budget is not rendered yet.
        const before = all.slice(0, gi).reduce((n, [, l]) => n + l.length, 0);
        if (before >= renderLimit) return null;
        const rows = list.slice(0, Math.max(0, renderLimit - before));
        return (
        <div key={k}>
          <h3 className="mb-1.5 flex items-center gap-2 px-1 font-display text-sm font-bold capitalize">
            <CalendarClock className="size-4 text-primary" aria-hidden="true" />
            {k === "sem-data" ? "Horário a confirmar" : dayLabel(k, tz, now)}
            <span className="font-mono text-xs font-normal text-muted-foreground">
              ({list.length})
            </span>
          </h3>
          <Card className="overflow-hidden border-border/70 p-0">
            <ul className="divide-y divide-border/60">
              {rows.map((i) => (
                <li key={i.key} className="cv-card">
                  {i.kind === "fixture" ? (
                    <MatchCard
                      match={i.match}
                      tz={tz}
                      insight={insights.get(i.match.id)}
                      quote={odds[i.match.id]}
                      highlight={soonKeys.has(i.key)}
                      insightLoading={insightLoading}
                      layout="schedule"
                      clock={clock}
                      myPickName={myPicks.get(i.match.id)}
                      lineOpen={lineOpen[i.match.id]}
                    />
                  ) : (
                    <CatalogMatchCard
                      game={i.game}
                      report={analyses[i.game.marketId]}
                      loading={researchLoading}
                      researchError={researchError}
                      tz={tz}
                      layout="schedule"
                      clock={clock}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
        );
      })}
      {renderLimit >= items.length && (total > items.length || showAll) ? (
        <button
          type="button"
          onClick={onToggleAll}
          className="min-h-11 w-full rounded-lg border px-3 py-2 text-xs font-semibold hover:bg-accent sm:min-h-0"
        >
          {showAll ? "Mostrar menos" : "Mostrar todas as " + total + " partidas"}
        </button>
      ) : null}
    </section>
  );
}

/** Official finished/cancelled fixtures of the last 18 h, with verified score. */
export function ClosedList({ rows, tz }: { rows: ClosedMatchRow[]; tz: string }) {
  return (
    <section aria-label="Partidas encerradas">
      <SectionHead
        title="Encerradas recentemente"
        eyebrow="Últimas 18 horas · placar oficial"
        count={rows.length}
      />
      {rows.length === 0 ? (
        <EmptyState title="Nenhuma partida encerrada nas últimas 18 horas." />
      ) : (
        <Card className="overflow-hidden border-border/70 p-0">
          <ul className="divide-y divide-border/60">
            {rows.map((m) => {
              const cancelled = m.status === "cancelled";
              const hasScore = !cancelled && m.team1_score !== null && m.team2_score !== null;
              return (
                <li key={m.id}>
                  <Link
                    to="/partidas/$matchId"
                    params={{ matchId: m.id }}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary md:grid-cols-[6.75rem_minmax(0,1fr)_8rem_1rem] md:gap-x-4"
                  >
                    <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground md:block">
                      {formatDateTime(m.scheduled_at, tz)}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-[10px] text-muted-foreground">
                        {m.format ? m.format + " · " : ""}
                        {m.tournament?.name ?? "Torneio não informado"}
                        <span className="md:hidden"> · {formatDateTime(m.scheduled_at, tz)}</span>
                      </p>
                      {(
                        [
                          [m.team1, m.team1_id, m.team1_score],
                          [m.team2, m.team2_id, m.team2_score],
                        ] as const
                      ).map(([t, id, sc], i) => (
                        <div key={i} className="flex min-w-0 items-center gap-2">
                          <TeamLogo url={t?.logo_url} name={t?.name ?? "A definir"} size="size-5" />
                          <span
                            className={
                              "min-w-0 flex-1 truncate text-sm " +
                              (m.winner_team_id && m.winner_team_id === id
                                ? "font-bold"
                                : "text-muted-foreground")
                            }
                          >
                            {t?.name ?? "A definir"}
                          </span>
                          {hasScore && (
                            <span className="font-mono text-sm font-semibold tabular-nums md:hidden">
                              {sc}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="text-right">
                      {hasScore && (
                        <p className="hidden font-mono text-base font-bold tabular-nums md:block">
                          {m.team1_score}–{m.team2_score}
                        </p>
                      )}
                      <Badge variant={cancelled ? "warning" : "secondary"} className="text-[9px]">
                        {cancelled ? "CANCELADA" : "ENCERRADA"}
                      </Badge>
                    </div>
                    <ChevronRight
                      className="hidden size-4 text-muted-foreground group-hover:text-primary md:block"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Link
        to="/partidas-anteriores"
        className="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
      >
        Ver todas as partidas anteriores →
      </Link>
    </section>
  );
}
