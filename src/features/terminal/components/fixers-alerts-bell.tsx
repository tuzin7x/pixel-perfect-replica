import { Link } from "@tanstack/react-router";
import { relativeTime } from "@/lib/relative-time";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Siren } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { markAlerts } from "@/lib/alerts.functions";
import { useAdminAlerts } from "./suspicious-notifier";

const hhmm = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const TONE = { 1: "bg-red-500", 2: "bg-amber-400", 3: "bg-zinc-500" } as const;

/**
 * What the Fixers bell shows (owner 2026-11-25): only elite wallets, genuinely suspicious wallets (possible insider,
 * marked by the team, repeat offender) and elite candidates. Pure.
 */
export type BellKind = "elite" | "suspeita" | "candidata";
export function bellKind(i: { wallet?: { kind: string; reasons: string[] } | undefined }): BellKind | null {
  const w = i.wallet;
  if (!w) return null;
  if (w.kind === "elite") return "elite";
  const r = new Set(w.reasons ?? []);
  if (r.has("insider") || r.has("marcada") || r.has("reincidente")) return "suspeita";
  if (r.has("candidata_elite")) return "candidata";
  return null;
}
const LABEL: Record<BellKind, string> = { elite: "carteira elite 👑", suspeita: "carteira suspeita", candidata: "candidata a elite" };
const KIND_TXT: Record<string, string> = { entrou: "entrou", aumentou: "aumentou", saiu: "saiu", trocou_de_lado: "trocou de lado", elite: "entrou" };

/** Header bell of the Fixers alerts (admins): every closed on-screen notice stays here. */
export function FixersAlertsBell() {
  const q = useAdminAlerts(true);
  const client = useQueryClient();
  const mark = useServerFn(markAlerts);
  const m = useMutation({ mutationFn: (keys: string[]) => mark({ data: { keys } }), onSuccess: () => void client.invalidateQueries({ queryKey: ["alerts"] }) });
  if (q.isError) return null;
  const all = (q.data?.items ?? []).filter((i) => bellKind(i) !== null);
  const items = all.slice(0, 20);
  const unread = all.filter((i) => !i.read);
  return (
    <Popover>
      <PopoverTrigger className="relative flex size-11 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/[0.06] outline-none transition-colors hover:border-red-500/80 focus-visible:ring-2 focus-visible:ring-ring sm:size-10">
        <Siren className="size-5 text-red-300" aria-hidden="true" />
        <span className="sr-only">Alertas do Fixers</span>
        {unread.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">{unread.length > 99 ? "99+" : unread.length}</span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
          <p className="text-sm font-bold">Alertas do Fixers</p>
          {unread.length > 0 && (
            <button type="button" disabled={m.isPending} onClick={() => m.mutate(unread.map((i) => i.key))} className="text-xs font-semibold text-muted-foreground hover:text-foreground">Marcar todos como lidos</button>
          )}
        </div>
        <ul className="max-h-[60vh] divide-y divide-border/50 overflow-y-auto">
          {!items.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum alerta agora.</li>}
          {items.map((i) => (
            <li key={i.key} className={i.read ? "opacity-60" : ""}>
              <Link to={(i.link?.to ?? "/pro-terminal/alertas") as never} params={i.link?.params as never} onClick={() => !i.read && m.mutate([i.key])}
                className="flex gap-3 px-4 py-3 hover:bg-muted/40">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${TONE[i.priority]}`} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[11px] text-muted-foreground" title={hhmm(i.wallet?.at ?? i.at)}>{relativeTime(i.wallet?.at ?? i.at)}</span>
                  {i.wallet ? (
                    <span className="block text-sm font-semibold leading-snug">
                      {i.wallet.match}: {LABEL[bellKind(i)!]} {KIND_TXT[i.wallet.kind] ?? i.wallet.kind.replace(/_/g, " ")} · <b>{i.wallet.team ?? "?"}</b> · {i.wallet.market ?? "mercado"} · US$ {i.wallet.usd.toLocaleString("pt-BR")}
                    </span>
                  ) : <span className="block text-sm font-semibold leading-snug">{i.title}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link to="/pro-terminal/alertas" className="block border-t border-border/60 px-4 py-2.5 text-center text-sm font-semibold hover:bg-muted/40">Ver todos os alertas</Link>
      </PopoverContent>
    </Popover>
  );
}
