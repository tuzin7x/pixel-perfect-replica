import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flag, FlagOff, Users } from "lucide-react";
import { getMatchBettors, getSuspiciousWallet, markSuspiciousWallet } from "@/lib/integrity-monitor.functions";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { friendlyCard } from "./terminal-friendly";
import { TerminalState, terminalDate } from "./terminal-shared";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const TAG: Record<string, { label: string; tone: string; hint: string }> = {
  marcada: { label: "marcada", tone: "border-red-500/60 text-red-300", hint: "Você marcou esta carteira como suspeita" },
  nova: { label: "nova", tone: "border-amber-500/50 text-amber-300", hint: "Vista pelo 7x pela primeira vez há menos de 7 dias" },
  grande: { label: "grande", tone: "border-sky-500/50 text-sky-300", hint: "US$ 1.000 ou mais neste jogo" },
  contra_o_fluxo: { label: "contra o fluxo", tone: "border-zinc-400/50 text-zinc-200", hint: "Aposta no lado oposto ao da maioria do dinheiro" },
  saiu_antes_do_jogo: { label: "saiu antes do jogo", tone: "border-orange-500/50 text-orange-300", hint: "Vendeu tudo antes do início" },
  trocou_de_lado: { label: "trocou de lado", tone: "border-orange-500/50 text-orange-300", hint: "Estava num time e passou para o outro" },
};
const STATUS: Record<string, string> = { comprando: "posicionada", saiu: "saiu", dois_lados: "nos dois lados" };
const KIND: Record<string, string> = { entrou: "entrou", aumentou: "aumentou", saiu: "saiu", trocou_de_lado: "trocou de lado" };

/** "Quem está apostando" (dona 2026-11-23): every observed wallet in the match, with entries and exits. */
export function MatchBettorsPanel({ matchId }: { matchId: string }) {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getMatchBettors);
  const q = useQuery({
    queryKey: ["integrity", "bettors", matchId],
    queryFn: () => read({ data: { matchId } }),
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { persist: false },
  });
  const client = useQueryClient();
  const mark = useServerFn(markSuspiciousWallet);
  const m = useMutation({
    mutationFn: (v: { address: string; on: boolean }) => mark({ data: v }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["integrity"] }),
  });
  const [onlySusp, setOnlySusp] = useState(false);
  const [side, setSide] = useState<"all" | "A" | "B">("all");
  const [more, setMore] = useState(false);
  const d = q.data;
  const team = (s: "A" | "B" | null) => (!d || !s ? "—" : s === "A" ? d.match.teamA : d.match.teamB);
  const rows = (d?.bettors ?? []).filter((b) => (!onlySusp || b.suspicious) && (side === "all" || b.holding === side));
  const shown = more ? rows : rows.slice(0, 20);
  const events = (d?.events ?? []).filter((e) => !onlySusp || e.suspicious).slice(0, more ? 60 : 12);
  const suspCount = (d?.bettors ?? []).filter((b) => b.suspicious).length;
  return (
    <section id="quem-aposta" className={friendlyCard} aria-label="Quem está apostando">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Users className="size-5" aria-hidden="true" /> Quem está apostando
        </h2>
        {d && (
          <p className="text-xs text-muted-foreground">
            {d.total} carteira(s) observada(s) · <b className={suspCount ? "text-red-300" : ""}>{suspCount} suspeita(s)</b>
          </p>
        )}
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={!q.isLoading && !q.isError && !d} noun="as carteiras" />
      {d && (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar carteiras">
            <button type="button" aria-pressed={onlySusp} onClick={() => setOnlySusp(!onlySusp)}
              className={"min-h-9 rounded-full border px-3 text-sm " + (onlySusp ? "border-red-500/60 bg-red-500/10 text-red-200" : "border-border")}>
              Só suspeitas
            </button>
            {([["all", "Os dois times"], ["A", d.match.teamA], ["B", d.match.teamB]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={side === k} onClick={() => setSide(k)}
                className={"min-h-9 max-w-full truncate rounded-full border px-3 text-sm " + (side === k ? "border-primary/60 bg-primary/15" : "border-border")}>
                {l}
              </button>
            ))}
          </div>
          {m.isError && <p role="alert" className="mt-2 text-sm text-red-300">{(m.error as Error).message}</p>}
          {!rows.length ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {d.total ? "Nenhuma carteira neste filtro." : "Ainda não observamos operações neste jogo. A coleta roda a cada 5 minutos."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border/60 rounded-xl border border-border/60">
              {shown.map((b) => (
                <li key={b.wallet} className={"grid grid-cols-1 gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center " + (b.suspicious ? "bg-red-500/[0.04]" : "")}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm">
                      <Link to="/pro-terminal/wallets/$address" params={{ address: b.wallet }} className="font-mono font-semibold hover:underline">
                        {b.alias ?? short(b.wallet)}
                      </Link>
                      {b.suspicious && <span className="rounded-full bg-red-500/15 px-1.5 text-[11px] font-bold text-red-300">suspeita</span>}
                      {b.followed && <span className="rounded-full border border-border px-1.5 text-[11px]">seguida</span>}
                      {b.tags.map((t) => (
                        <span key={t} title={TAG[t]?.hint} className={"rounded-full border px-1.5 text-[11px] " + (TAG[t]?.tone ?? "border-border")}>
                          {TAG[t]?.label ?? t}
                        </span>
                      ))}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {STATUS[b.status]}{b.holding ? ` em ${team(b.holding)}` : ""} · {usd(b.usd)} movimentados
                      {b.toA > 0 && b.toB > 0 ? ` (${usd(b.toA)} → ${d.match.teamA}, ${usd(b.toB)} → ${d.match.teamB})` : ""} · {b.fills} operação(ões) · última{" "}
                      {terminalDate(new Date(b.lastTs).toISOString(), timezone)}
                    </p>
                    {b.note && <p className="text-xs text-muted-foreground">Nota: {b.note}</p>}
                  </div>
                  <button type="button" disabled={m.isPending} onClick={() => m.mutate({ address: b.wallet, on: !b.tags.includes("marcada") })}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-border px-2.5 text-xs font-semibold hover:bg-muted">
                    {b.tags.includes("marcada") ? <><FlagOff className="size-3.5" aria-hidden="true" /> Desmarcar</> : <><Flag className="size-3.5" aria-hidden="true" /> Marcar como suspeita</>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 20 && (
            <button type="button" onClick={() => setMore(!more)} className="mt-2 min-h-9 text-sm font-semibold text-muted-foreground hover:text-foreground">
              {more ? "Mostrar menos" : `Mostrar todas (${rows.length})`}
            </button>
          )}
          <h3 className="mt-4 text-sm font-semibold">Entradas e saídas recentes</h3>
          {events.length ? (
            <ol className="mt-2 space-y-1 text-sm">
              {events.map((e, i) => (
                <li key={`${e.wallet}:${e.ts}:${i}`} className="flex flex-wrap gap-x-1.5">
                  <span className="text-muted-foreground">{terminalDate(new Date(e.ts).toISOString(), timezone)}</span>
                  <Link to="/pro-terminal/wallets/$address" params={{ address: e.wallet }} className="font-mono hover:underline">{e.alias ?? short(e.wallet)}</Link>
                  {e.suspicious && <span className="font-bold text-red-300">(suspeita)</span>}
                  <span><b>{KIND[e.kind]}</b> {e.kind === "saiu" ? "de" : "em"} {team(e.side)} · {usd(e.usd)} · {e.market}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">Nada neste filtro.</p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Uma carteira é "suspeita" quando você a marcou ou segue, quando é nova e aposta alto, ou quando aposta alto e troca de lado ou sai antes do jogo.
            Quando uma suspeita entra, aumenta, sai ou troca de lado num jogo ao vivo ou das próximas 6 h, você recebe um aviso em Alertas (e no Telegram, se ligado).
            São operações observadas, não prova de intenção.
          </p>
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
