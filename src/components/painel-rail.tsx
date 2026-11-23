import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CalendarDays, Check, ChevronRight, Coins, Gift, Trophy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getPregameOpinionHistory } from "@/lib/opinions/pregame-opinions.functions";
import { getMyArenaPicks } from "@/lib/arena-picks.functions";
import { computeArenaStats, pct } from "@/lib/arena/stats";
import heroOperator from "@/assets/hero-operator.jpg";
import { useArenaStatus, useClaimDailyCoins } from "@/lib/use-arena-status";

const fmtPct = (v: number | null) =>
  v === null ? "—" : (Math.round(v * 1000) / 10).toLocaleString("pt-BR") + "%";

function Bar({ value, label }: { value: number | null; label: string }) {
  const w = value === null ? 0 : Math.max(2, Math.min(100, value * 100));
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value * 100)}
    >
      <div className="h-full rounded-full bg-signal" style={{ width: w + "%" }} />
    </div>
  );
}

/** Real 7x Bot ledger (pregame_opinions), same query/cache as the Bot WinRate page. */
export function BotPerformanceCard({ className }: { className?: string }) {
  const fetch = useServerFn(getPregameOpinionHistory);
  const q = useQuery({
    queryKey: ["pregame_opinions_v2", "all", "all", 0, "all", "all", "", null, null],
    queryFn: () => fetch({ data: { period: "all", status: "all", page: 0 } }),
    staleTime: 60_000,
    retry: 0,
  });
  const st = q.data?.stats;
  const formats = (q.data?.byFormat ?? []).filter((f) => f.format !== "unknown");
  return (
    <Card className={cn("flex flex-col border-border/70 bg-hud p-4 md:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Performance do 7x Bot</h2>
        <Link
          to="/bot-winrate"
          className="inline-flex shrink-0 items-center rounded-lg border border-border/70 px-2.5 py-1 text-xs font-semibold hover:border-primary/60"
        >
          Bot WinRate
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
      {q.isPending ? (
        <div className="mt-4 grid flex-1 grid-cols-2 gap-4" aria-busy="true">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : q.isError || !q.data?.ready ? (
        <p role="alert" className="mt-4 text-sm text-muted-foreground">
          Desempenho indisponível agora. Os jogos continuam acessíveis.
        </p>
      ) : !st || st.picks === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Nenhum palpite pré-jogo registrado ainda.
        </p>
      ) : (
        <div className="mt-3 grid flex-1 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:divide-x sm:divide-border/60">
          <div>
            <p className="text-sm text-muted-foreground">WinRate geral</p>
            <p className="font-display text-4xl font-extrabold tabular-nums">
              {fmtPct(st.winrate)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              <span className="font-semibold text-success">{st.won}V</span> ·{" "}
              <span className="font-semibold text-destructive">{st.lost}D</span> em {st.resolved}{" "}
              resolvidos
            </p>
            <div className="mt-2.5">
              <Bar value={st.winrate} label="WinRate geral" />
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">
              {st.pending} pendentes · {st.voids} anulados · {st.abstained} abstenções
            </p>
          </div>
          <div className="sm:pl-4">
            <p className="text-sm text-muted-foreground">Por formato</p>
            <ul className="mt-1.5 space-y-2">
              {(["BO1", "BO3", "BO5"] as const).map((f) => {
                const r = formats.find((x) => x.format === f);
                return (
                  <li
                    key={f}
                    className="grid grid-cols-[2.5rem_3.5rem_minmax(0,1fr)] items-center gap-2 text-xs"
                  >
                    <span className="rounded bg-secondary px-1.5 py-0.5 text-center font-mono text-[10px] font-bold">
                      {f}
                    </span>
                    <span
                      className="font-mono font-semibold tabular-nums"
                      title={r ? `${r.won}V · ${r.lost}D` : "sem resultados"}
                    >
                      {r?.resolved ? fmtPct(r.winrate) : "—"}
                    </span>
                    <Bar value={r?.resolved ? r.winrate : null} label={"WinRate " + f} />
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
              Só palpites gravados antes do início e liquidados pelo placar oficial.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/** ISO dates (YYYY-MM-DD) of the Monday–Sunday week containing `today`. */
function weekOf(today: string): string[] {
  const d = new Date(today + "T12:00:00Z");
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setUTCDate(monday.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
}

/** Real virtual-Coins balance + daily +5 claim (server-derived ledger). */
export function RewardsRail() {
  const status = useArenaStatus();
  const claim = useClaimDailyCoins();
  const st = status.data;
  const week = st ? weekOf(st.today) : [];
  return (
    <>
      <Card className="border-border/70 bg-hud p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">Seu saldo</h2>
          {st && (
            <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
              {st.owner ? "Nível ∞" : `Nível ${st.level} · ${st.rank.name}`}
            </span>
          )}
        </div>
        {status.isPending ? (
          <Skeleton className="mt-3 h-12" />
        ) : status.isError ? (
          <p role="alert" className="mt-3 text-xs text-muted-foreground">
            Saldo indisponível agora.
          </p>
        ) : (
          <div className="mt-3 flex items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-warning/15">
              <Coins className="size-7 text-warning" aria-hidden="true" />
            </span>
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {st!.coins}
              <span className="ml-1.5 text-base font-bold text-muted-foreground">Coins</span>
            </p>
          </div>
        )}
        {st && (
          <div className="mt-3">
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>{st.owner ? "∞" : st.xp} XP</span>
              <span>
                {st.owner ? "Nível infinito" : `${st.into}/${st.need} até o nível ${st.level + 1}`}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-signal"
                style={{ width: st.progress * 100 + "%" }}
              />
            </div>
          </div>
        )}
        <p className="mt-2 text-[10px] text-muted-foreground">
          Coins virtuais da Arena: não são dinheiro, não podem ser compradas nem sacadas.
        </p>
      </Card>
      <Card className="border-border/70 bg-hud p-4">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15">
            <CalendarDays className="size-5 text-primary" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-bold">Recompensa diária</h2>
            <p className="text-xs text-muted-foreground">
              Entre todos os dias e ganhe <span className="font-bold text-primary">+5 Coins</span>
            </p>
          </div>
        </div>
        <ol className="mt-3 grid grid-cols-7 gap-1" aria-label="Recompensas desta semana">
          {DAYS.map((d, i) => {
            const day = week[i];
            const done = Boolean(day && st?.claimDays.includes(day));
            const today = day === st?.today;
            return (
              <li
                key={d}
                aria-label={d + (done ? ": resgatado" : today ? ": hoje" : "")}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg border py-1.5 text-[10px]",
                  done
                    ? "border-success/50 bg-success/15 text-success"
                    : today
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border/60 bg-background/40 text-muted-foreground",
                )}
              >
                <span className="font-semibold">{d}</span>
                {done ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Gift className="size-3.5" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          disabled={!st || st.claimedToday || claim.isPending}
          onClick={() => claim.mutate()}
          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary sm:h-10 font-display text-sm font-bold text-primary-foreground shadow-glow transition-opacity disabled:opacity-50 disabled:shadow-none"
        >
          <Coins className="size-4" aria-hidden="true" />
          {st?.claimedToday
            ? "Resgatado hoje · volte amanhã"
            : claim.isPending
              ? "Resgatando…"
              : "Resgatar +5 Coins"}
        </button>
      </Card>
    </>
  );
}

/** Arena promo with the user's own private record (RLS owner-only). */
export function ArenaRail() {
  const fetch = useServerFn(getMyArenaPicks);
  const q = useQuery({
    queryKey: ["arena_my_picks"],
    queryFn: () => fetch(),
    staleTime: 60_000,
    retry: 0,
  });
  const s = q.data ? computeArenaStats(q.data.picks) : null;
  return (
    <Link
      to="/arena"
      className="group relative block overflow-hidden rounded-xl border border-primary/30 bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <img
        src={heroOperator}
        alt=""
        width={1600}
        height={640}
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover object-right opacity-35"
      />
      <div
        className="absolute inset-0 bg-gradient-to-r from-card via-card/90 to-card/40"
        aria-hidden="true"
      />
      <div className="relative p-4">
        <div className="flex items-center gap-2">
          <Trophy className="size-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-base font-bold">Arena de Palpites</h2>
          <span className="rounded bg-primary px-1 py-px text-[9px] font-bold text-primary-foreground">
            NOVO
          </span>
        </div>
        {q.isPending ? (
          <Skeleton className="mt-3 h-10" />
        ) : !s || s.total === 0 ? (
          <p className="mt-2 max-w-[16rem] text-xs leading-5 text-muted-foreground">
            Palpite com unidades virtuais antes do jogo e acompanhe seu histórico privado.
          </p>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">
              {s.won}V · {s.lost}D
            </span>{" "}
            · acerto {pct(s.hitRate)} · {s.pending} pendentes
          </p>
        )}
        <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary">
          <Gift className="size-3.5" aria-hidden="true" />
          Abrir Arena
          <ArrowRight
            className="size-3.5 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </span>
      </div>
    </Link>
  );
}
