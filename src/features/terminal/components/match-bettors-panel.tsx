import { useState } from "react";
import { WalletChip } from "@/components/wallet-chip";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flag, FlagOff, Users } from "lucide-react";
import { getMatchBettors, getSuspiciousWallet, markSuspiciousWallet } from "@/lib/integrity-monitor.functions";
import { friendlyCard } from "./terminal-friendly";
import { TerminalState } from "./terminal-shared";
import { relativeTime } from "@/lib/relative-time";
import { accountAge } from "@/lib/engine/match-bettors";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const TAG: Record<string, { label: string; tone: string; hint: string }> = {
  insider: { label: "possível insider", tone: "border-red-500 bg-red-500/25 text-red-100", hint: "3 ou mais sinais fortes e independentes ao mesmo tempo (concentração, jogo nichado, timing, entrada coordenada, mercado específico, andou junto com elite, perfil de elite), com US$ 300+" },
  marcada: { label: "marcada", tone: "border-red-500/60 text-red-300", hint: "Você marcou esta carteira como suspeita" },
  concentrada: { label: "capital concentrado", tone: "border-zinc-400/50 text-zinc-200", hint: "US$ 500+ aqui com no máximo 3 outros mercados de CS no histórico. Sozinho não é suspeita." },
  nicho: { label: "jogo nichado", tone: "border-zinc-400/50 text-zinc-200", hint: "Jogo tier 3/4 em que esta carteira colocou 20%+ do dinheiro pré-jogo. Sozinho não é suspeita." },
  timing: { label: "antecipou o mercado", tone: "border-zinc-400/50 text-zinc-200", hint: "Entrou na última hora antes do jogo e o lado subiu 5¢+ até o início. Sozinho não é suspeita." },
  coordenada: { label: "entrada coordenada", tone: "border-zinc-400/50 text-zinc-200", hint: "2+ outras carteiras entraram no mesmo resultado em até 10 min, com valores parecidos. Sozinho não é suspeita." },
  com_elite: { label: "andou junto com elite", tone: "border-yellow-400/50 text-yellow-200", hint: "Comprou o mesmo resultado (US$ 200+) até 10 min depois de uma carteira elite 👑. Sozinho não é suspeita." },
  perfil_elite: { label: "perfil de elite", tone: "border-yellow-400/50 text-yellow-200", hint: "Aposta parecida com as carteiras elite 👑 (nota 70+ em Carteira elite). Sozinho não é suspeita." },
  mercado_especifico: { label: "mercado específico", tone: "border-zinc-400/50 text-zinc-200", hint: "US$ 300+ pré-jogo em mapa, handicap ou total, metade ou mais do que apostou. Sozinho não é suspeita." },
  reincidente: { label: "reincidente", tone: "border-red-500 bg-red-500/20 text-red-200", hint: "Já foi suspeita em 2+ partidas, ou numa partida com Suspeita alta no índice de fix" },
  nova: { label: "conta nova", tone: "border-amber-500/50 text-amber-300", hint: "Conta criada na Polymarket há até 4 meses" },
  grande: { label: "grande", tone: "border-sky-500/50 text-sky-300", hint: "US$ 1.000 ou mais neste jogo" },
  contra_o_fluxo: { label: "contra o fluxo", tone: "border-zinc-400/50 text-zinc-200", hint: "Aposta no lado oposto ao da maioria do dinheiro" },
  saiu_antes_do_jogo: { label: "saiu antes do jogo", tone: "border-orange-500/50 text-orange-300", hint: "Vendeu tudo antes do início" },
  trocou_de_lado: { label: "trocou de lado", tone: "border-orange-500/50 text-orange-300", hint: "Estava num time e passou para o outro" },
};
const KIND: Record<string, string> = { entrou: "entrou", aumentou: "aumentou", saiu: "saiu", trocou_de_lado: "trocou de lado" };

/** Important tags only ("nova" alone is noise: most wallets are new to the 7x). */
const SHOWN_TAGS = ["insider", "marcada", "reincidente", "concentrada", "nicho", "timing", "coordenada", "mercado_especifico", "com_elite", "perfil_elite", "grande", "trocou_de_lado", "saiu_antes_do_jogo", "contra_o_fluxo"] as const;
export const MIN_EVENT_USD = 20;

/** "Quem está apostando" (owner 2026-11-23, simplified): who, which team, how much, how long ago. */
export function MatchBettorsPanel({ matchId }: { matchId: string }) {
  const read = useServerFn(getMatchBettors);
  const q = useQuery({
    queryKey: ["integrity", "bettors", matchId],
    queryFn: () => read({ data: { matchId } }),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
  const client = useQueryClient();
  const mark = useServerFn(markSuspiciousWallet);
  const m = useMutation({
    mutationFn: (v: { address: string; on: boolean }) => mark({ data: v }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["integrity"] }),
  });
  const [filter, setFilter] = useState<"all" | "susp" | "A" | "B">("all");
  const [more, setMore] = useState(false);
  const d = q.data;
  const team = (s: "A" | "B" | null) => (!d || !s ? "—" : s === "A" ? d.match.teamA : d.match.teamB);
  const rows = (d?.bettors ?? []).filter((b) => filter === "all" || (filter === "susp" ? b.suspicious : b.holding === filter));
  const shown = more ? rows : rows.slice(0, 10);
  const suspCount = (d?.bettors ?? []).filter((b) => b.suspicious).length;
  const sum = (s: "A" | "B") => (d?.bettors ?? []).filter((b) => b.holding === s).reduce((t, b) => t + b.netUsd, 0);
  return (
    <section id="quem-aposta" className={friendlyCard} aria-label="Quem está apostando">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Users className="size-5" aria-hidden="true" /> Quem está apostando</h2>
        {d && <p className="text-sm text-muted-foreground"><b className="text-foreground">{d.total}</b> carteiras{suspCount ? <> · <b className="text-red-300">{suspCount} suspeita(s)</b></> : null}</p>}
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={!q.isLoading && !q.isError && !d} noun="as carteiras" />
      {d && (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar carteiras">
            {([["all", "Todas"], ["susp", `Suspeitas (${suspCount})`], ["A", `${d.match.teamA} · ${usd(sum("A"))}`], ["B", `${d.match.teamB} · ${usd(sum("B"))}`]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                className={"min-h-9 max-w-full truncate rounded-full border px-3 text-sm font-semibold " + (filter === k ? (k === "susp" ? "border-red-500/60 bg-red-500/15 text-red-100" : "border-primary/60 bg-primary/15") : "border-border text-muted-foreground")}>
                {l}
              </button>
            ))}
          </div>
          {m.isError && <p role="alert" className="mt-2 text-sm text-red-300">{(m.error as Error).message}</p>}
          {!rows.length ? (
            <p className="mt-3 text-sm text-muted-foreground">{d.total ? "Nenhuma carteira neste filtro." : "Ainda não vimos apostas neste jogo."}</p>
          ) : (
            <ul className="mt-3 divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
              {shown.map((b) => {
                const marked = b.tags.includes("marcada");
                const tags = SHOWN_TAGS.filter((t) => t !== "marcada" && b.tags.includes(t)).sort((x) => (x === "reincidente" ? -1 : 0));
                return (
                  <li key={b.wallet} className={"grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-3 py-2 pr-2 " + (b.suspicious ? "bg-red-500/[0.06]" : "")}
                    title={`${b.fills} operação(ões) · US$ ${Math.round(b.toA)} em ${d.match.teamA}, US$ ${Math.round(b.toB)} em ${d.match.teamB}`}>
                    <span aria-hidden="true" className={"h-full min-h-10 " + (b.holding === "A" ? "bg-team-a" : b.holding === "B" ? "bg-team-b" : "bg-zinc-600")} />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5">
                        <WalletChip address={b.wallet} label={b.alias} />
                        {b.suspicious && <span className="rounded bg-red-500/20 px-1.5 text-[10px] font-black text-red-300">SUSPEITA</span>}
                        {b.joinedAt != null && (b.tags.includes("nova")
                          ? <span title="Conta criada na Polymarket há até 4 meses" className="rounded border border-amber-500/50 bg-amber-500/10 px-1.5 text-[10px] font-bold text-amber-300">conta nova · {accountAge(b.joinedAt, Date.now())}</span>
                          : <span title="Idade da conta na Polymarket" className="rounded border border-border px-1.5 text-[10px] text-muted-foreground">conta de {accountAge(b.joinedAt, Date.now())}</span>)}
                        {tags.slice(0, 2).map((t) => <span key={t} title={TAG[t]?.hint} className={"rounded border px-1.5 text-[10px] " + (TAG[t]?.tone ?? "border-border")}>{TAG[t]?.label ?? t}</span>)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {b.status === "saiu" ? "saiu do jogo" : <>em <b className="text-foreground">{team(b.holding)}</b>{b.status === "dois_lados" ? " (nos dois lados)" : ""}</>} · {relativeTime(b.lastTs)}
                        {b.markets?.length ? <> · {b.markets.slice(0, 3).join(", ")}</> : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-black tabular-nums">{usd(b.usd)}</span>
                      <button type="button" disabled={m.isPending} onClick={() => m.mutate({ address: b.wallet, on: !marked })}
                        title={marked ? "Desmarcar suspeita" : "Marcar como suspeita (você recebe aviso quando ela entrar ou sair de um jogo)"}
                        aria-label={marked ? "Desmarcar suspeita" : "Marcar como suspeita"}
                        className={"flex size-8 items-center justify-center rounded-lg border " + (marked ? "border-red-500/60 bg-red-500/15 text-red-300" : "border-border text-muted-foreground hover:text-foreground")}>
                        {marked ? <FlagOff className="size-4" aria-hidden="true" /> : <Flag className="size-4" aria-hidden="true" />}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 10 && (
            <button type="button" onClick={() => setMore(!more)} className="mt-2 min-h-9 text-sm font-semibold text-muted-foreground hover:text-foreground">
              {more ? "Mostrar só as 10 maiores" : `Ver todas (${rows.length})`}
            </button>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground">Barra colorida = time em que a carteira está. Bandeira = marcar como suspeita (você recebe aviso quando ela entrar ou sair de um jogo). Fato observado, não prova.</p>
        </>
      )}
    </section>
  );
}

/** Mark/unmark button for the wallet profile. */
export function MarkSuspiciousButton({ address }: { address: string }) {
  const read = useServerFn(getSuspiciousWallet);
  const q = useQuery({ queryKey: ["integrity", "suspicious", address.toLowerCase()], queryFn: () => read({ data: { address } }), staleTime: 30_000, meta: { persist: false } });
  const client = useQueryClient();
  const mark = useServerFn(markSuspiciousWallet);
  const m = useMutation({
    mutationFn: (on: boolean) => mark({ data: { address, on } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["integrity"] }),
  });
  const marked = q.data?.marked ?? false;
  return (
    <button type="button" disabled={q.isLoading || m.isPending} onClick={() => m.mutate(!marked)} aria-pressed={marked}
      title="Carteiras marcadas geram aviso quando entram ou saem de um jogo"
      className={"inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold " + (marked ? "border-red-500/60 bg-red-500/10 text-red-200" : "border-border hover:bg-muted")}>
      {marked ? <FlagOff className="size-4" aria-hidden="true" /> : <Flag className="size-4" aria-hidden="true" />}
      {marked ? "Marcada como suspeita (desmarcar)" : "Marcar como suspeita"}
    </button>
  );
}
