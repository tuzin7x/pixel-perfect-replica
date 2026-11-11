import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useMyArenaPicks } from "@/lib/use-my-arena-picks";
import { matchesBoardSearch } from "@/lib/board-view";
import { OUTCOME_LABEL, SETTLE_REASON_LABEL, type ArenaOutcome } from "@/lib/arena/ledger-rules";
import {
  ARENA_PERIODS,
  FORMATS,
  computeArenaStats,
  filterArenaPicks,
  pct,
  type ArenaPeriod,
  type ArenaResultFilter,
} from "@/lib/arena/stats";
import { formatDateTime } from "@/lib/format";
import { QueryErrorNotice } from "@/components/query-error";

const RESULTS: ArenaResultFilter[] = ["all", "pending", "won", "lost", "void"];
const TONE: Record<ArenaOutcome, string> = {
  pending: "text-muted-foreground",
  won: "text-success",
  lost: "text-destructive",
  void: "text-muted-foreground",
};

function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "min-h-11 min-w-11 rounded-md border px-2.5 text-xs sm:min-h-8 sm:min-w-0",
            value === o.id
              ? "border-primary bg-primary/15 text-primary"
              : "border-border/70 text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string | undefined;
  tone?: string | undefined;
}) {
  return (
    <div className="rounded-lg border border-border/70 bg-card/60 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className={cn("mt-1 font-mono text-xl font-bold", tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function ArenaPickHistory({ tz }: { tz: string }) {
  const q = useMyArenaPicks();
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<ArenaPeriod>("all");
  const [format, setFormat] = useState<"all" | (typeof FORMATS)[number]>("all");
  const [result, setResult] = useState<ArenaResultFilter>("all");
  const all = q.data?.picks ?? [];
  // Stats ignore the result filter (it would distort the hit rate).
  const scoped = useMemo(
    () => filterArenaPicks(all, { period, result: "all", format }),
    [all, period, format],
  );
  const stats = useMemo(() => computeArenaStats(scoped), [scoped]);
  const rows = useMemo(
    () =>
      scoped.filter(
        (p) =>
          (result === "all" || p.outcome === result) &&
          matchesBoardSearch([p.team1Name, p.team2Name, p.pickedName, p.tournamentName], search),
      ),
    [scoped, result, search],
  );

  return (
    <section className="mt-8" aria-labelledby="arena-history-title">
      <div>
        <h2 id="arena-history-title" className="text-sm font-bold">
          Meus palpites e estatísticas
        </h2>
        <p className="text-[11px] text-muted-foreground">
          Privado: só você vê. Coins virtuais, sem dinheiro real.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Seg
          label="Período"
          value={period}
          onChange={setPeriod}
          options={ARENA_PERIODS.map((p) => ({ id: p.id, label: p.label }))}
        />
        <Seg
          label="Formato"
          value={format}
          onChange={setFormat}
          options={[{ id: "all", label: "Todos BO" }, ...FORMATS.map((f) => ({ id: f, label: f }))]}
        />
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">
        Período pelo horário oficial de início da partida.
      </p>

      {q.isPending ? (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-busy="true">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : q.isError ? (
        <QueryErrorNotice className="mt-3" what="seus palpites" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : all.length === 0 ? (
        <Card className="mt-3 p-4 text-sm text-muted-foreground">
          Nenhum palpite ainda. Abra uma partida agendada no{" "}
          <Link to="/painel" className="inline-flex min-h-11 min-w-11 items-center text-primary underline underline-offset-2 sm:min-h-0 sm:min-w-0">
            Painel
          </Link>{" "}
          para registrar o seu.
        </Card>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label="Taxa de acerto"
              value={pct(stats.hitRate)}
              tone={stats.hitRate !== null ? "text-foreground" : "text-muted-foreground"}
              sub={
                stats.resolved
                  ? `${stats.won} vitórias de ${stats.resolved} resolvidos (anulados e pendentes fora)`
                  : "Sem palpites resolvidos no filtro."
              }
            />
            <Stat
              label="Resultados"
              value={`${stats.won}V · ${stats.lost}D`}
              sub={`${stats.void} anulados · ${stats.pending} pendentes · ${stats.total} no total`}
            />
            <Stat
              label="Coins ganhas"
              value={"+" + stats.unitsWon}
              tone="text-success"
              sub={`Perdidas: ${stats.unitsLost} · em jogo: ${stats.unitsPending}`}
            />
            <Stat
              label="Resultado líquido"
              value={
                stats.netUnits === null
                  ? "—"
                  : (stats.netUnits > 0 ? "+" : "") + stats.netUnits + " Coins"
              }
              tone={
                stats.netUnits === null
                  ? "text-muted-foreground"
                  : stats.netUnits >= 0
                    ? "text-success"
                    : "text-destructive"
              }
              sub={stats.netUnavailableReason ?? "Coins virtuais, sem dinheiro real"}
            />
          </div>

          <div tabIndex={0} role="region" aria-label="Tabela dos seus palpites" className="mt-3 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring rounded-lg border border-border/70">
            <table className="w-full min-w-[420px] text-xs">
              <caption className="sr-only">Desempenho por formato</caption>
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left">
                    Formato
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    V
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    D
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Anul.
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Pend.
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Acerto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Coins +/−
                  </th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {FORMATS.map((f) => {
                  const b = stats.byFormat[f];
                  return (
                    <tr key={f} className="border-t border-border/60">
                      <th scope="row" className="px-3 py-2 text-left font-sans font-semibold">
                        {f}
                      </th>
                      <td className="px-3 py-2 text-right">{b.won}</td>
                      <td className="px-3 py-2 text-right">{b.lost}</td>
                      <td className="px-3 py-2 text-right">{b.void}</td>
                      <td className="px-3 py-2 text-right">{b.pending}</td>
                      <td className="px-3 py-2 text-right">
                        {b.resolved ? `${pct(b.hitRate)} (${b.won}/${b.resolved})` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className="text-success">{b.unitsWon}</span> /{" "}
                        <span className="text-destructive">{b.unitsLost}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-4 text-muted-foreground">
            <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            Coins ganhas = Coins × odd − Coins apostadas nos acertos (odd lida pelo servidor no
            registro; palpites antigos sem odd pagaram 2,00×, regra encerrada em 11/11/2026). Perdidas = Coins apostadas nos erros.
            Anulados devolvem as Coins.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold">Detalhes</h3>
            <Seg
              label="Resultado"
              value={result}
              onChange={setResult}
              options={RESULTS.map((r) => ({
                id: r,
                label:
                  (r === "all" ? "Todos" : OUTCOME_LABEL[r]) +
                  " " +
                  (r === "all" ? scoped.length : stats[r]),
              }))}
            />
          </div>
          <label className="mt-2 block">
            <span className="sr-only">Buscar por equipe ou torneio</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar equipe ou torneio"
              className="h-9 w-full max-w-sm rounded-md border border-border/70 bg-background/50 px-3 text-xs placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
          </label>
          {q.data?.truncated && (
            <p className="mt-1 text-[11px] text-warning">
              Mostrando os 5.000 palpites mais recentes.
            </p>
          )}
          {rows.length === 0 ? (
            <Card className="mt-2 p-4 text-sm text-muted-foreground">
              {all.length === 0 ? (
                <>
                  Você ainda não registrou nenhum palpite.{" "}
                  <Link to="/painel" className="font-semibold text-primary hover:underline">
                    Escolha uma partida no Painel
                  </Link>{" "}
                  e use “Palpitar”.
                </>
              ) : (
                "Nenhum palpite neste filtro."
              )}
            </Card>
          ) : (
            <ul className="mt-2 space-y-2">
              {rows.map((p) => {
                const hasScore =
                  p.team1Score !== null && p.team2Score !== null && p.outcome !== "pending";
                return (
                  <li key={p.id}>
                    <Link
                      to="/partidas/$matchId"
                      params={{ matchId: p.matchId }}
                      className="block rounded-lg border border-border/70 bg-card/60 p-3 transition-colors hover:border-border"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-sm font-semibold">
                          {p.team1Name ?? "?"}{" "}
                          {hasScore ? (
                            <span className="font-mono">
                              {p.team1Score}–{p.team2Score}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">vs</span>
                          )}{" "}
                          {p.team2Name ?? "?"}
                        </p>
                        <span className={cn("text-xs font-bold", TONE[p.outcome])}>
                          {OUTCOME_LABEL[p.outcome]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {p.format} · {p.tournamentName ?? "Torneio não informado"} · início{" "}
                        {formatDateTime(p.scheduledAt, tz)}
                      </p>
                      <p className="mt-1 text-xs">
                        Escolha:{" "}
                        <span className="font-semibold text-pick">{p.pickedName ?? "?"}</span> ·{" "}
                        {p.stakeCoins ?? 0} Coins ·{" "}
                        {p.odds
                          ? "odd " + p.odds.toLocaleString("pt-BR", { minimumFractionDigits: 2 })
                          : "sem odd (2,00×)"}
                        {p.winnerName && (
                          <span className="text-muted-foreground">
                            {" "}
                            · vencedor oficial {p.winnerName}
                          </span>
                        )}
                        {p.settleReason && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {SETTLE_REASON_LABEL[p.settleReason] ?? p.settleReason}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        Registrado {formatDateTime(p.createdAt, tz)}
                        {p.settledAt ? " · liquidado " + formatDateTime(p.settledAt, tz) : ""}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
