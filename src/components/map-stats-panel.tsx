import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Map as MapIcon } from "lucide-react";
import { getMatchMapStats } from "@/lib/map-stats.functions";
import { cn } from "@/lib/utils";
import { DEFAULT_TZ, formatDay } from "@/lib/format";
import type { ProbableVeto } from "@/lib/engine/map-stats";

const pct = (v: number) => String(Math.round(v * 1000) / 10).replace(".", ",") + "%";
function Cell({ s }: { s: { played: number; won: number; winrate: number } | null }) {
  if (!s) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="tabular-nums">
      <b className={cn(s.winrate >= 0.6 ? "text-success" : s.winrate <= 0.4 ? "text-destructive" : "text-foreground")}>{pct(s.winrate)}</b>
      <span className="ml-1 text-[11px] text-muted-foreground">{s.won}V {s.played - s.won}D</span>
    </span>
  );
}

/** Map win rates of both teams in the 90 days before kickoff (Liquipedia, CC BY-SA 3.0). Display only. */
export function MapStatsPanel({ matchId, team1, team2, tz = DEFAULT_TZ }: { matchId: string; team1: string; team2: string; tz?: string }) {
  const fetch = useServerFn(getMatchMapStats);
  const q = useQuery({ queryKey: ["map_stats_v2", matchId], queryFn: () => fetch({ data: { matchId } }), staleTime: 10 * 60_000 });
  const d = q.data;
  return (
    <section className="mt-5 rounded-xl border border-border/70 bg-card/85 p-4 md:p-5" aria-label="Estatísticas de mapas">
      <div className="flex items-center gap-2">
        <MapIcon className="size-5 text-primary-glow" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Mapas · últimos 3 meses antes do jogo</h2>
      </div>
      {q.isPending && <p className="mt-3 text-sm text-muted-foreground">Carregando…</p>}
      {q.isError && <p className="mt-3 text-sm text-destructive">Não foi possível carregar os mapas.</p>}
      {d && !d.available && <p className="mt-3 text-sm text-muted-foreground">A coleta de mapas ainda não está ativa neste servidor.</p>}
      {d?.available && d.compare.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Ainda não há mapas registrados destas equipes. A coleta da Liquipedia é gradual (1 chamada a cada 2 s); os campeonatos S, A e B entram primeiro.
        </p>
      )}
      {d?.available && d.compare.length > 0 && (
        <div tabIndex={0} role="region" aria-label="Tabela de mapas" className="mt-3 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <table className="w-full min-w-[420px] text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground">
              <th className="py-1.5 font-medium">Mapa</th><th className="py-1.5 font-medium">{team1}</th><th className="py-1.5 font-medium">{team2}</th><th className="py-1.5 font-medium">Vantagem</th>
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {d.compare.map((r) => (
                <tr key={r.map}>
                  <td className="py-2 font-semibold">{r.map}</td>
                  <td className="py-2"><Cell s={r.team1} /></td>
                  <td className="py-2"><Cell s={r.team2} /></td>
                  <td className="py-2 text-xs">{r.edge === null ? <span className="text-muted-foreground">amostra pequena</span>
                    : Math.abs(r.edge) < 0.1 ? <span className="text-muted-foreground">equilibrado</span>
                    : <span className="font-semibold text-primary-glow">{r.edge > 0 ? team1 : team2} +{Math.round(Math.abs(r.edge) * 100)} p.p.</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(d.veto1.series > 0 || d.veto2.series > 0) && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {([[team1, d.veto1], [team2, d.veto2]] as const).map(([name, v]) => (
                <div key={name} className="rounded-lg border border-border/60 p-2.5 text-xs">
                  <p className="font-semibold">{name} <span className="font-normal text-muted-foreground">· vetos em {v.series} séries</span></p>
                  <p className="mt-1"><span className="text-success">Escolhe:</span> {v.picks.length ? v.picks.map(x => `${x.map} (${x.n})`).join(", ") : "—"}</p>
                  <p><span className="text-destructive">Bane:</span> {v.bans.length ? v.bans.map(x => `${x.map} (${x.n})`).join(", ") : "—"}</p>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {([[team1, d.probable1], [team2, d.probable2]] as const).map(([name, v]) => (
              <ProbableVetoCard key={name} name={name} v={v ?? null} tz={tz} />
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {d.team1.mapsPlayed} mapas de {team1} e {d.team2.mapsPlayed} de {team2} nos 90 dias antes do jogo. "Vantagem" exige 3+ mapas de cada lado.
            Ainda não entra no cálculo do palpite (aguarda teste retroativo). Fonte: <a className="inline-flex min-h-11 items-center underline sm:min-h-0" href="https://liquipedia.net/counterstrike/" target="_blank" rel="noreferrer">Liquipedia</a>, CC BY-SA 3.0; times ligados pelo nome.
          </p>
        </div>
      )}
    </section>
  );
}

/** The label every probable-veto card carries, with or without a tendency (AGENTS.md:
 * "always labelled 'inferido por frequência, não é veto'"; render test in map-stats-panel.test.tsx). */
export const PROBABLE_VETO_LABEL = "Inferido por frequência, não é veto";

/** Frequency tendency only: "provável ban/escolha" inferred from how often the
 * team played each active-pool map; never a real veto and never a pick input. */
export function ProbableVetoCard({ name, v, tz }: { name: string; v: ProbableVeto | null; tz: string }) {
  return (
    <div data-probable-veto="" className="rounded-lg border border-dashed border-border/60 p-2.5 text-xs">
      <p className="font-semibold">{name} <span className="font-normal text-muted-foreground">· veto provável por frequência</span></p>
      {!v || !v.eligible ? (
        <>
          <p className="mt-1 text-muted-foreground">Amostra pequena ({v?.mapsPlayed ?? 0} mapas; precisa de 8+ em 90 dias). Sem tendência.</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{PROBABLE_VETO_LABEL} · Liquipedia (CC BY-SA 3.0){v ? " · " + formatDay(v.from, tz) + " a " + formatDay(v.to, tz) : ""}</p>
        </>
      ) : (
        <>
          <p className="mt-1"><span className="text-destructive">Provável ban:</span> {v.likelyBans.length ? v.likelyBans.join(", ") + " (0 jogos)" : "nenhum mapa do pool com 0 jogos"}</p>
          <p><span className="text-success">Provável escolha:</span> {v.likelyPicks.length ? v.likelyPicks.map((x) => `${x.map} (${x.n})`).join(", ") : "—"}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {PROBABLE_VETO_LABEL} · Liquipedia (CC BY-SA 3.0) · n = {v.mapsPlayed} mapas · {formatDay(v.from, tz)} a {formatDay(v.to, tz)} ·
            pool {v.poolSource === "dados" ? "ativo pelos dados" : "padrão (poucos dados)"}: {v.pool.join(", ")}
          </p>
        </>
      )}
    </div>
  );
}
