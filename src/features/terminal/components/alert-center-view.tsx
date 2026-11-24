import { useEffect, useRef, useState } from "react";
import { relativeTime } from "@/lib/relative-time";
import { WalletChip } from "@/components/wallet-chip";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellRing, Check, CheckCheck, CircleAlert, FileText, Siren, Wallet, Workflow } from "lucide-react";
import { getAlerts, markAlerts } from "@/lib/alerts.functions";
import type { AlertItem, AlertKind } from "@/lib/alerts.server";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalPageIntro, TerminalEmpty, friendlyCard } from "./terminal-friendly";
import { TerminalState, terminalDate } from "./terminal-shared";
import { LatencyStrip } from "./latency-strip";

const KIND: Record<AlertKind, { label: string; icon: typeof Bell }> = {
  suspeita: { label: "Suspeita", icon: Siren },
  carteira: { label: "Carteira", icon: Wallet },
  entrada: { label: "Entrada simulada", icon: Workflow },
  coleta: { label: "Coleta", icon: CircleAlert },
  copytrade: { label: "Conta real", icon: Wallet },
  relatorio: { label: "Relatório final", icon: FileText },
};
const PRIORITY = { 1: "Urgente", 2: "Importante", 3: "Informativo" } as const;
const PRIORITY_TONE = { 1: "border-red-500/50 text-red-200", 2: "border-amber-500/50 text-amber-200", 3: "border-border text-muted-foreground" } as const;
const iso = (ms: number) => new Date(ms).toISOString();

function canNotify() {
  return typeof window !== "undefined" && "Notification" in window;
}

export function AlertCenterView() {
  const { timezone } = useTerminalPreferences();
  const read = useServerFn(getAlerts);
  const mark = useServerFn(markAlerts);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["alerts"], queryFn: () => read(), staleTime: 30_000, refetchInterval: 60_000, meta: { persist: false } });
  const m = useMutation({ mutationFn: (keys: string[]) => mark({ data: { keys } }), onSuccess: () => void client.invalidateQueries({ queryKey: ["alerts"] }) });
  const [filter, setFilter] = useState<"unread" | "all" | AlertKind>("unread");
  const [perm, setPerm] = useState<string>(() => (canNotify() ? Notification.permission : "unsupported"));
  const seen = useRef<Set<string> | null>(null);
  const items: AlertItem[] = q.data?.items ?? [];

  // Browser notification for new urgent/important alerts while the page is open (only with permission).
  useEffect(() => {
    if (!q.data) return;
    const keys = new Set(items.map((i) => i.key));
    if (seen.current && perm === "granted") {
      for (const i of items) if (!i.read && i.priority <= 2 && !seen.current.has(i.key)) {
        try { new Notification(i.title, { body: i.detail, tag: i.key }); } catch { /* blocked by the browser */ }
      }
    }
    seen.current = keys;
  }, [q.data, items, perm]);

  const [limit, setLimit] = useState(30);
  const matching = items.filter((i) => (filter === "unread" ? !i.read : filter === "all" ? true : i.kind === filter));
  const shown = matching.slice(0, limit);
  const unreadKeys = items.filter((i) => !i.read).map((i) => i.key);
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Fixers" title="Central de alertas" icon={BellRing}
        description="Tudo o que merece atenção, num lugar só: subidas de suspeita, movimentos de carteiras relevantes, entradas simuladas e problemas da coleta.">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{q.data ? `${q.data.unread} não lido(s)` : "—"}</span>
          {perm === "default" && (
            <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3" onClick={() => void Notification.requestPermission().then(setPerm)}>
              <Bell className="size-4" aria-hidden="true" /> Avisar no navegador
            </button>
          )}
          {perm === "granted" && <span className="text-xs text-muted-foreground">Avisos do navegador ligados enquanto esta página estiver aberta.</span>}
          {perm === "denied" && <span className="text-xs text-muted-foreground">Avisos bloqueados nas configurações do navegador.</span>}
        </div>
      </TerminalPageIntro>
      <LatencyStrip screenUpdatedAt={q.dataUpdatedAt || undefined} />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtro">
        {([["unread", "Não lidos"], ["all", "Todos"], ["suspeita", "Suspeita"], ["carteira", "Carteiras"], ["entrada", "Entradas"], ["coleta", "Coleta"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={"min-h-9 rounded-full border px-3 text-sm " + (filter === k ? "border-primary/60 bg-primary/15" : "border-border")}>{label}</button>
        ))}
        {unreadKeys.length > 0 && (
          <button type="button" disabled={m.isPending} onClick={() => m.mutate(unreadKeys)} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm">
            <CheckCheck className="size-4" aria-hidden="true" /> Marcar todos como lidos
          </button>
        )}
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="os alertas" />
      {q.data?.gaps.map((g) => <p key={g} className="text-sm text-amber-300">Fonte indisponível: {g}</p>)}
      {q.data && !shown.length && <TerminalEmpty title={filter === "unread" ? "Nada novo" : "Nenhum alerta"}>Nenhum alerta neste filtro nas últimas {q.data.hours} h.</TerminalEmpty>}
      <ul className="space-y-2">
        {shown.map((i) => {
          const K = KIND[i.kind];
          return (
            <li key={i.key} className={friendlyCard + (i.read ? " opacity-70" : "")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={"rounded-full border px-2 py-0.5 font-bold " + PRIORITY_TONE[i.priority]}>{PRIORITY[i.priority]}</span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground"><K.icon className="size-3.5" aria-hidden="true" />{K.label}</span>
                    <span className="text-muted-foreground">{terminalDate(iso(i.at), timezone)}</span>
                    {!i.read && <span className="rounded bg-primary/20 px-1.5 font-bold text-primary">novo</span>}
                  </p>
                  {i.wallet ? (
                    <>
                      <p className="mt-1 text-base font-black">{i.wallet.match}</p>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {([
                          ["Quando", relativeTime(i.wallet.at)],
                          ["O que fez", i.wallet.kind.replace(/_/g, " ")],
                          ["Time · mercado", `${i.wallet.team ?? "?"} · ${i.wallet.market ?? "?"}`],
                          ["Valor", "US$ " + i.wallet.usd.toLocaleString("pt-BR")],
                        ] as const).map(([l, v]) => (
                          <div key={l} className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{l}</p>
                            <p className="truncate text-sm font-bold">{v}</p>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">Carteira <WalletChip address={i.wallet.address} />{i.wallet.reasons.length ? ` · ${i.wallet.reasons.join(", ").replace(/_/g, " ")}` : ""}</p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 font-semibold">{i.title}</p>
                      <p className="whitespace-pre-line text-sm text-muted-foreground">{i.detail}</p>
                    </>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {i.link && (
                    <Link to={i.link.to} params={i.link.params as never} onClick={() => !i.read && m.mutate([i.key])}
                      className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground">Abrir</Link>
                  )}
                  {!i.read && (
                    <button type="button" onClick={() => m.mutate([i.key])} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm" aria-label={`Marcar como lido: ${i.title}`}>
                      <Check className="size-4" aria-hidden="true" /> Lido
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {matching.length > shown.length && (
        <button type="button" onClick={() => setLimit((n) => n + 30)} className="w-full rounded-xl border border-border py-3 text-sm font-bold hover:bg-muted">
          Ver mais ({matching.length - shown.length} restantes)
        </button>
      )}
    </div>
  );
}
