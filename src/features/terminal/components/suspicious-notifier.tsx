import { useCallback, useEffect, useRef, useState } from "react";
import { relativeTime } from "@/lib/relative-time";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowRight, Siren, X } from "lucide-react";
import { getAlerts } from "@/lib/alerts.functions";
import { polymarketProfileUrl } from "@/lib/polymarket-links";

type Item = NonNullable<Awaited<ReturnType<typeof getAlerts>>>["items"][number];
const SHOWN_KEY = "7x-suspect-toasts-v1";
const KIND: Record<string, { label: string; tone: string }> = {
  entrou: { label: "ENTROU NO JOGO", tone: "bg-red-500 text-white" },
  aumentou: { label: "AUMENTOU A APOSTA", tone: "bg-orange-500 text-black" },
  saiu: { label: "SAIU DO JOGO", tone: "bg-sky-400 text-black" },
  trocou_de_lado: { label: "TROCOU DE LADO", tone: "bg-fuchsia-500 text-white" },
  elite: { label: "CARTEIRA ELITE ENTROU", tone: "bg-amber-400 text-black" },
};
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function readShown(): Set<string> | null {
  try { const raw = localStorage.getItem(SHOWN_KEY); return raw ? new Set<string>(JSON.parse(raw)) : null; } catch { return new Set(); }
}
function saveShown(s: Set<string>) {
  try { localStorage.setItem(SHOWN_KEY, JSON.stringify([...s].slice(-400))); } catch { /* private mode */ }
}

/**
 * Real time for staff (owner 2026-11-23): a new suspicious-wallet event or a new on-chain fill refreshes the alerts
 * and the Fixers screens at once (throttled to one refresh per 3 s), instead of waiting for the 30 s poll.
 */
export function useFixersRealtime(enabled: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const dirty = new Set<string>();
    const flush = () => { timer = null; for (const k of dirty) void client.invalidateQueries({ queryKey: [k] }); dirty.clear(); };
    const mark = (...keys: string[]) => { keys.forEach((k) => dirty.add(k)); if (!timer) timer = setTimeout(flush, 3000); };
    let ch: ReturnType<typeof supabase.channel> | null = null;
    const start = () => {
      if (ch || document.visibilityState !== "visible") return;
      ch = supabase.channel("fixers-live")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "wallet_match_events" }, () => mark("alerts", "integrity"))
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_fills" }, () => mark("integrity"))
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "elite_entries" }, () => mark("alerts", "integrity"))
        .subscribe();
    };
    const stop = () => { if (ch) { void supabase.removeChannel(ch); ch = null; } };
    const onVis = () => (document.visibilityState === "visible" ? start() : stop());
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); stop(); if (timer) clearTimeout(timer); };
  }, [enabled, client]);
}

export function useAdminAlerts(enabled: boolean) {
  const read = useServerFn(getAlerts);
  return useQuery({ queryKey: ["alerts"], queryFn: () => read(), enabled, staleTime: 15_000, refetchInterval: 30_000, refetchIntervalInBackground: false, retry: 0, meta: { persist: false } });
}

export const NOTICE_SECONDS = 15;
/** Only recent moves pop on screen (owner 2026-11-23); anything older stays in the bell. */
export const NOTICE_MAX_AGE_MS = 10 * 60_000;

function SuspectToast({ item, onClose, onOpen }: { item: Item; onClose: () => void; onOpen: () => void }) {
  const w = item.wallet!;
  const [left, setLeft] = useState(NOTICE_SECONDS);
  useEffect(() => {
    const t = window.setInterval(() => setLeft((n) => n - 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => { if (left <= 0) onClose(); }, [left, onClose]);
  const k = KIND[w.kind] ?? { label: w.kind.toUpperCase(), tone: "bg-red-500 text-white" };
  const profile = polymarketProfileUrl(w.address);
  return (
    <div className={"w-[min(92vw,380px)] overflow-hidden rounded-xl border text-zinc-100 " + (w.kind === "elite" ? "border-amber-400/70 bg-[#141006] shadow-[0_0_50px_-10px_rgba(251,191,36,0.7)]" : "border-red-500/60 bg-[#120708] shadow-[0_0_50px_-10px_rgba(255,31,61,0.8)]")}>
      <div className="flex items-center gap-2 bg-gradient-to-r from-red-600/40 to-transparent px-3 py-2">
        <Siren className={"size-4 " + (w.kind === "elite" ? "text-amber-300" : "text-red-300")} aria-hidden="true" />
        <span className={"text-xs font-black uppercase tracking-wider " + (w.kind === "elite" ? "text-amber-200" : "text-red-200")}>{w.kind === "elite" ? "Dinheiro esperto" : "Carteira suspeita"}</span>
        <span className="ml-auto font-mono text-xs text-zinc-300" title={hhmm(w.at)}>{relativeTime(w.at)}</span>
        <span className="flex size-7 items-center justify-center rounded-full border border-red-400/60 font-mono text-xs font-black text-red-100 tabular-nums" aria-label={`Fecha em ${Math.max(0, left)} segundos`}>{Math.max(0, left)}</span>
        <button type="button" onClick={onClose} aria-label="Fechar aviso" className="flex size-7 items-center justify-center rounded-md text-zinc-300 hover:bg-white/10">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="h-1 bg-white/10" aria-hidden="true">
        <div className="h-full bg-red-500 transition-[width] duration-1000 ease-linear" style={{ width: `${(Math.max(0, left) / NOTICE_SECONDS) * 100}%` }} />
      </div>
      <div className="space-y-2 px-3 py-3">
        <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-black ${k.tone}`}>{k.label}</span>
        <p className="text-base font-black leading-tight">{w.match}</p>
        <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-2 text-center">
          <div className="rounded-lg bg-white/5 px-2 py-1.5"><p className="text-[10px] uppercase text-zinc-400">Time</p><p className="text-sm font-bold leading-tight [overflow-wrap:anywhere]">{w.team ?? "—"}</p></div>
          <div className="rounded-lg bg-white/5 px-2 py-1.5"><p className="text-[10px] uppercase text-zinc-400">Mercado</p><p className="truncate text-sm font-bold">{w.market ?? "—"}</p></div>
          <div className="rounded-lg bg-white/5 px-2 py-1.5"><p className="text-[10px] uppercase text-zinc-400">Valor</p><p className="truncate text-sm font-bold text-red-200">{usd(w.usd)}</p></div>
        </div>
        <p className="text-xs text-zinc-400">
          {profile ? <a href={profile} target="_blank" rel="noopener noreferrer" className="font-mono font-semibold text-sky-300 hover:underline">{w.address.slice(0, 6)}…{w.address.slice(-4)} ↗</a> : null}
          {w.reasons.length ? ` · ${w.reasons.join(", ").replace(/_/g, " ")}` : ""}{w.ops > 1 ? ` · ${w.ops} operações` : ""}
        </p>
        <button type="button" onClick={onOpen} className="flex min-h-9 w-full items-center justify-center gap-1 rounded-lg bg-red-500 text-sm font-black text-white hover:bg-red-400">
          Ver o jogo <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * On-screen notice for every new suspicious-wallet event, on any page, for admins (owner 2026-11-23). Each notice is
 * shown once: closing it (or letting it expire) never brings it back; it stays in the header bell and in Alertas.
 */
export function SuspiciousWalletNotifier({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate();
  const q = useAdminAlerts(enabled);
  useFixersRealtime(enabled);
  const shown = useRef<Set<string> | null>(null);
  // One notice on screen at a time (owner 2026-11-23): 15 s with a countdown, then the next in line.
  const queue = useRef<Item[]>([]);
  const showing = useRef(false);
  const showNext = useCallback(() => {
    const i = queue.current.shift();
    if (!i) { showing.current = false; return; }
    showing.current = true;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      toast.dismiss(i.key);
      window.setTimeout(showNext, 400);
    };
    toast.custom(() => (
      <SuspectToast item={i} onClose={close} onOpen={() => { close(); if (i.link) void navigate(i.link as never); }} />
    ), { id: i.key, duration: Infinity, onDismiss: close });
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try { new Notification(`${i.wallet!.kind === "elite" ? "Carteira elite" : "Carteira suspeita"} · ${i.wallet!.match}`, { body: `${KIND[i.wallet!.kind]?.label ?? i.wallet!.kind} · ${i.wallet!.team ?? ""} · ${i.wallet!.market ?? ""} · ${usd(i.wallet!.usd)}`, tag: i.key }); } catch { /* blocked */ }
    }
  }, [navigate]);
  useEffect(() => {
    if (!q.data) return;
    if (!shown.current) {
      const stored = readShown();
      // First visit on this browser: older events are already history; only the newest becomes a notice.
      shown.current = stored ?? new Set(q.data.items.filter((i) => i.wallet).sort((a, b) => b.at - a.at).slice(1).map((i) => i.key));
    }
    const fresh = q.data.items.filter((i) => i.wallet && !i.read && !shown.current!.has(i.key) && Date.now() - i.wallet.at < NOTICE_MAX_AGE_MS)
      .sort((a, b) => a.at - b.at).slice(-10);
    for (const i of fresh) { shown.current.add(i.key); queue.current.push(i); }
    saveShown(shown.current);
    if (!showing.current && queue.current.length) showNext();
  }, [q.data, showNext]);
  return null;
}
