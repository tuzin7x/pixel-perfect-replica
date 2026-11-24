import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Users } from "lucide-react";
import { getPlayerForm } from "@/lib/integrity-monitor.functions";
import type { FormLevel } from "@/lib/engine/player-form";

const TONE: Record<FormLevel, string> = { muito_abaixo: "text-red-300 font-bold", abaixo: "text-amber-300", normal: "text-foreground", acima: "text-emerald-300", sem_base: "text-muted-foreground" };
const LABEL: Record<FormLevel, string> = { muito_abaixo: "muito abaixo", abaixo: "abaixo", normal: "normal", acima: "acima", sem_base: "sem base" };
const f2 = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(2).replace(".", ","));
const f0 = (x: number | null | undefined) => (x == null ? "—" : String(Math.round(x)));

/**
 * "Jogadores (FACEIT)" (owner 2026-11-24, in test): each player's normal before the match and, after each map FACEIT
 * publishes, his line against it. 2+ players of one team far below their normal on the same map is highlighted.
 * Only for matches played on FACEIT (ESEA, CCT…). An indication to look at, never proof.
 */
export function PlayerFormPanel({ matchId }: { matchId: string }) {
  const read = useServerFn(getPlayerForm);
  const q = useQuery({ queryKey: ["player-form", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 60_000, refetchInterval: 120_000, meta: { persist: false } });
  const d = q.data;
  if (q.isLoading || !d || !d.linked) return null;
  return (
    <section className="rounded-xl border border-border/60 p-3" aria-label="Jogadores (FACEIT)">
      <h3 className="flex items-center gap-1.5 text-sm font-bold"><Users className="size-4" aria-hidden="true" /> Jogadores (FACEIT)
        <span className="ml-auto rounded border border-amber-500/40 px-1.5 text-[10px] font-normal text-amber-300">em teste</span></h3>
      {d.collapses.length > 0 && (
        <ul className="mt-2 space-y-1">{d.collapses.map((c) => (
          <li key={c.map + c.team} className="rounded-md border border-red-500/50 bg-red-500/10 px-2 py-1 text-xs text-red-200">
            {c.map}: {c.players.length} jogadores de {c.teamName} muito abaixo do normal deles ({c.players.join(", ")}).
          </li>))}</ul>
      )}
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {d.teams.map((t, ti) => (
          <div key={ti} className="min-w-0">
            <p className="truncate text-xs font-bold">{t.name}</p>
            <table className="mt-1 w-full text-[11px]">
              <thead><tr className="text-muted-foreground"><th className="text-left font-normal">jogador</th><th className="font-normal">K/R normal</th><th className="font-normal">ADR normal</th>
                {d.maps.map((m) => <th key={m.map} className="font-normal">{m.map}</th>)}</tr></thead>
              <tbody>{t.players.map((p) => (
                <tr key={p.id}>
                  <td className="max-w-24 truncate">{p.nickname}</td>
                  <td className="text-center font-mono">{f2(p.base?.kr)}</td>
                  <td className="text-center font-mono">{f0(p.base?.adr)}</td>
                  {d.maps.map((m) => { const x = m.players.find((y) => y.id === p.id); return (
                    <td key={m.map} className={"text-center font-mono " + (x ? TONE[x.form.level] : "text-muted-foreground")} title={x ? `${x.kills}-${x.deaths}, ADR ${f0(x.adr)} · ${LABEL[x.form.level]}` : ""}>
                      {x ? `${f2(x.kr)}` : "—"}</td>); })}
                </tr>))}</tbody>
            </table>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Normal = mediana das últimas 20 partidas FACEIT de cada jogador (K/R = abates por round). Por mapa: vermelho = muito abaixo do normal, amarelo = abaixo, verde = acima.
        {d.maps.length === 0 ? " A FACEIT publica as linhas de cada jogador quando o mapa termina." : ""} Jogo ruim acontece; isso é um indício, não prova.
      </p>
    </section>
  );
}
