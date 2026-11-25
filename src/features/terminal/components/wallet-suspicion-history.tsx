import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { History, Siren } from "lucide-react";
import { getWalletSuspicionHistory } from "@/lib/integrity-monitor.functions";
import { relativeTime } from "@/lib/relative-time";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const REASON: Record<string, string> = {
  insider: "possível insider", concentrada: "capital concentrado", nicho: "jogo nichado", timing: "antecipou o mercado",
  coordenada: "entrada coordenada", mercado_especifico: "mercado específico", com_elite: "andou junto com elite", perfil_elite: "perfil de elite", marcada: "marcada pela equipe", grande: "aposta grande", trocou_de_lado: "trocou de lado",
  saiu_antes_do_jogo: "saiu antes do jogo", nova: "conta nova", contra_o_fluxo: "contra o fluxo",
};
const KIND: Record<string, string> = { entrou: "entrou", aumentou: "aumentou", saiu: "saiu", trocou_de_lado: "trocou de lado" };
const LEVEL: Record<string, string> = { normal: "Normal", atencao: "Atenção", suspeita: "Suspeita", alta: "Suspeita alta" };

/** Every match in which this wallet was flagged as suspicious (owner 2026-11-24), newest first. */
export function WalletSuspicionHistory({ address }: { address: string }) {
  const read = useServerFn(getWalletSuspicionHistory);
  const q = useQuery({ queryKey: ["integrity", "wallet-history", address.toLowerCase()], queryFn: () => read({ data: { address } }), staleTime: 60_000, meta: { persist: false } });
  const d = q.data;
  return (
    <section className={"rounded-2xl border bg-card p-4 " + (d?.repeatOffender ? "border-red-500/60" : "border-border/70")} aria-label="Histórico de suspeita">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-lg font-black"><History className="size-5 text-primary" aria-hidden="true" />Histórico de suspeita</h2>
        {d?.repeatOffender && <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-2 py-0.5 text-xs font-black text-red-200"><Siren className="size-3.5" aria-hidden="true" />REINCIDENTE</span>}
        {d && <span className="ml-auto text-sm text-muted-foreground"><b className="text-foreground">{d.matches.length}</b> partida(s) · <b className="text-foreground">{d.genuineMatches}</b> com suspeita própria</span>}
      </div>
      {q.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Carregando…</p>
        : q.isError || !d ? <p className="mt-3 text-sm text-red-300">Histórico indisponível agora.</p>
        : !d.matches.length ? <p className="mt-3 text-sm text-muted-foreground">Esta carteira ainda não foi suspeita em nenhuma partida acompanhada pelo 7x.</p>
        : (
          <ol className="mt-3 space-y-2">
            {d.matches.map((m: any) => (
              <li key={m.matchId} className={"rounded-xl border p-3 " + (m.genuine ? "border-red-500/40 bg-red-500/[0.04]" : "border-border/60")}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <Link to="/partidas/$matchId" params={{ matchId: m.matchId }} className="font-bold hover:underline">{m.match}</Link>
                  {m.tournament && <span className="text-xs text-muted-foreground">{m.tournament}</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{relativeTime(Date.parse(m.last))}</span>
                </div>
                <p className="mt-1 text-sm">
                  {m.kinds.map((k: string) => KIND[k] ?? k).join(", ")} {m.teams.length ? <>em <b>{m.teams.join(" e ")}</b></> : null} · <b className="font-mono">{usd(m.usd)}</b>
                  {m.markets.length ? <span className="text-muted-foreground"> · {m.markets.join(", ")}</span> : null}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1 text-[11px]">
                  {m.reasons.filter((r: string) => r !== "compras_altas_repetidas").map((r: string) => <span key={r} className="rounded border border-red-500/40 px-1.5 text-red-200">{REASON[r] ?? r}</span>)}
                  {m.fix && <span className="rounded border border-border px-1.5">índice de fix {m.fix.score} · {LEVEL[m.fix.level] ?? m.fix.level}</span>}
                  {m.winner && <span className={"rounded px-1.5 font-semibold " + (m.backedWinner ? "bg-emerald-500/15 text-emerald-300" : "bg-muted text-muted-foreground")}>venceu {m.winner}{m.backedWinner ? " (o lado dela)" : ""}</span>}
                  {!m.winner && m.status && m.status !== "finished" && <span className="rounded bg-muted px-1.5 text-muted-foreground">{m.status === "live" ? "ao vivo" : "não terminou"}</span>}
                </div>
              </li>
            ))}
          </ol>
        )}
      <p className="mt-2 text-[11px] text-muted-foreground">Reincidente = suspeita por conta própria em 2 ou mais partidas, ou numa partida que chegou a Suspeita alta no índice de fix (últimos 60 dias). Ela entra já marcada nos próximos jogos. Indício, não prova.</p>
    </section>
  );
}
