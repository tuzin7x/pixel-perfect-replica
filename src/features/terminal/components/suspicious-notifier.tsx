import { useCallback, useEffect, useRef, useState } from "react";
import { relativeTime } from "@/lib/relative-time";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowRight, Siren, X } from "lucide-react";
import { getAlerts } from "@/lib/alerts.functions";
import { planNotices, NOTICE_MAX_PER_BATCH, type NoticeGroup, type NoticeMove } from "@/lib/engine/notice-throttle";
import { muteNoticesFor, readNoticePrefs } from "@/lib/notice-prefs";
import { useOneClickBet } from "@/features/operations/use-one-click-bet";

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

/** The page's own data first (owner 2026-11-25, "Ao vivo abaixo de 1 s"): the bell asks once the browser is idle after
 * the first paint (at most 1,5 s later); later refreshes and realtime pushes are unchanged. */
function useAfterFirstPaint(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const w = window as any;
    if (typeof w.requestIdleCallback === "function") { const id = w.requestIdleCallback(() => setReady(true), { timeout: 1500 }); return () => w.cancelIdleCallback?.(id); }
    const t = setTimeout(() => setReady(true), 800);
    return () => clearTimeout(t);
  }, []);
  return ready;
}

export function useAdminAlerts(enabled: boolean) {
  const read = useServerFn(getAlerts);
  const idle = useAfterFirstPaint();
  return useQuery({ queryKey: ["alerts"], queryFn: () => read(), enabled: enabled && idle, staleTime: 15_000, refetchInterval: 30_000, refetchIntervalInBackground: false, retry: 0, meta: { persist: false } });
}

export const NOTICE_SECONDS = 8;
/** Only recent moves pop on screen (owner 2026-11-23); anything older stays in the bell. */
export const NOTICE_MAX_AGE_MS = 10 * 60_000;

type Group = NoticeGroup<NoticeMove & { item: Item }>;
const matchKeyOf = (i: Item) => String((i.link as { params?: { matchId?: string } } | undefined)?.params?.matchId ?? i.wallet!.match);

/** One compact notice per match (several moves of the same match are summed), top-right, 8 s. */
function SuspectToast({ group, onClose, onOpen }: { group: Group; onClose: () => void; onOpen: () => void }) {
  const top = group.items[0]!.item, w = top.wallet!;
  const n = group.items.length;
  const elite = group.items.some((x) => x.kind === "elite");
  const [left, setLeft] = useState(NOTICE_SECONDS);
  // Countdown pauses while the mouse is on the notice or after a bet (so the result can be read).
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (paused || held) return;
    const t = window.setInterval(() => setLeft((x) => x - 1), 1000);
    return () => window.clearInterval(t);
  }, [paused, held]);
  useEffect(() => { if (left <= 0) onClose(); }, [left, onClose]);
  const k = KIND[w.kind] ?? { label: w.kind.toUpperCase(), tone: "bg-red-500 text-white" };
  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      className={"w-[min(92vw,340px)] overflow-hidden rounded-xl border text-zinc-100 " + (elite ? "border-amber-400/70 bg-[#141006]" : "border-red-500/60 bg-[#120708]")}>
      <div className="flex items-center gap-2 px-3 py-1.5">
        <Siren className={"size-4 " + (elite ? "text-amber-300" : "text-red-300")} aria-hidden="true" />
        <span className={"text-[11px] font-black uppercase tracking-wider " + (elite ? "text-amber-200" : "text-red-200")}>{elite ? "Dinheiro esperto" : "Carteira suspeita"}</span>
        <span className="ml-auto font-mono text-[11px] text-zinc-400" title={hhmm(group.at)}>{relativeTime(group.at)}</span>
        <button type="button" onClick={onClose} aria-label="Fechar aviso" className="flex size-7 items-center justify-center rounded-md text-zinc-300 hover:bg-white/10">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="h-0.5 bg-white/10" aria-hidden="true">
        <div className="h-full bg-red-500 transition-[width] duration-1000 ease-linear" style={{ width: `${(Math.max(0, left) / NOTICE_SECONDS) * 100}%` }} />
      </div>
      <button type="button" onClick={onOpen} className="block w-full space-y-1 px-3 py-2 text-left hover:bg-white/5">
        <p className="truncate text-sm font-black">{w.match}</p>
        <p className="text-xs text-zinc-300">
          {n > 1
            ? <>{n} movimentos · <b className="text-red-200">{usd(group.usd)}</b> · maior: {w.team ?? "—"} {usd(w.usd)}</>
            : <><span className={`mr-1 rounded px-1 py-0.5 text-[10px] font-black ${k.tone}`}>{k.label}</span>{w.team ?? "—"} · {w.market ?? "—"} · <b className="text-red-200">{usd(w.usd)}</b></>}
        </p>
      </button>
      {w.tokenId && w.kind !== "saiu" && <ToastBet tokenId={w.tokenId} outcome={w.outcome ?? w.team ?? "este lado"} onUse={() => setHeld(true)} />}
      <div className="flex border-t border-white/10 text-[11px] font-semibold">
        <button type="button" onClick={onOpen} className="flex min-h-8 flex-1 items-center justify-center gap-1 hover:bg-white/5">Ver o jogo <ArrowRight className="size-3.5" aria-hidden="true" /></button>
        <button type="button" onClick={() => { muteNoticesFor(3_600_000); onClose(); }} className="flex min-h-8 flex-1 items-center justify-center border-l border-white/10 text-zinc-400 hover:bg-white/5">Silenciar 1 h</button>
      </div>
    </div>
  );
}

/**
 * On-screen notices of suspicious and elite wallets, on any page, for admins (owner 2026-11-23), without flooding
 * (2026-11-24): one notice per match, a match pops at most once every 10 min, 2 per batch, "só importantes" or off in
 * Ajustes, "Silenciar 1 h" on the notice. Every move still reaches the bell and Alertas.
 */
export function SuspiciousWalletNotifier({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate();
  const q = useAdminAlerts(enabled);
  useFixersRealtime(enabled);
  const shown = useRef<Set<string> | null>(null);
  const lastByMatch = useRef(new Map<string, number>());
  const queue = useRef<Group[]>([]);
  const showing = useRef(false);
  const showNext = useCallback(() => {
    const g = queue.current.shift();
    if (!g) { showing.current = false; return; }
    showing.current = true;
    let closed = false;
    const id = "notice:" + g.matchKey + ":" + g.at;
    const close = () => {
      if (closed) return;
      closed = true;
      toast.dismiss(id);
      window.setTimeout(showNext, 400);
    };
    const link = g.items[0]!.item.link;
    toast.custom(() => (
      <SuspectToast group={g} onClose={close} onOpen={() => { close(); if (link) void navigate(link as never); }} />
    ), { id, duration: Infinity, onDismiss: close, position: "top-right" });
    const w = g.items[0]!.item.wallet!;
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try { new Notification(`${w.kind === "elite" ? "Carteira elite" : "Carteira suspeita"} · ${w.match}`, { body: g.items.length > 1 ? `${g.items.length} movimentos · ${usd(g.usd)}` : `${KIND[w.kind]?.label ?? w.kind} · ${w.team ?? ""} · ${w.market ?? ""} · ${usd(w.usd)}`, tag: id }); } catch { /* blocked */ }
    }
  }, [navigate]);
  useEffect(() => {
    if (!q.data) return;
    if (!shown.current) {
      const stored = readShown();
      // First visit on this browser: older events are already history; only the newest becomes a notice.
      shown.current = stored ?? new Set(q.data.items.filter((i) => i.wallet).sort((a, b) => b.at - a.at).slice(1).map((i) => i.key));
    }
    const now = Date.now();
    const fresh = q.data.items.filter((i) => i.wallet && !i.read && !shown.current!.has(i.key) && now - i.wallet.at < NOTICE_MAX_AGE_MS);
    for (const i of fresh) shown.current.add(i.key);
    saveShown(shown.current);
    const moves = fresh.map((i) => ({ key: i.key, matchKey: matchKeyOf(i), kind: i.wallet!.kind, usd: i.wallet!.usd, at: i.wallet!.at, item: i }));
    const { show } = planNotices(moves, lastByMatch.current, now, readNoticePrefs());
    for (const g of show) { lastByMatch.current.set(g.matchKey, now); queue.current.push(g); }
    // Never a backlog: at most 2 waiting; the rest is in the bell.
    queue.current = queue.current.slice(-NOTICE_MAX_PER_BATCH);
    if (!showing.current && queue.current.length) showNext();
  }, [q.data, showNext]);
  return null;
}

/** "Bet" on the notice (owner 2026-11-24): the side the wallet bought, its odd now, one click per amount. */
function ToastBet({ tokenId, outcome, onUse }: { tokenId: string; outcome: string; onUse: () => void }) {
  const { bet, ready, hasVault, server } = useOneClickBet();
  const [typed, setTyped] = useState("");
  const [ask, setAsk] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [res, setRes] = useState<{ ok: boolean; text: string; needUnlock?: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => { const bt = await import("@/lib/browser-trading"); const a = await bt.bestAsk(tokenId); if (alive) setAsk(a); };
    void tick();
    const t = window.setInterval(() => void tick(), 3000);
    return () => { alive = false; window.clearInterval(t); };
  }, [tokenId]);
  if (!ready) return null;
  const amounts = [5, 10, 25];
  const go = async (v: number) => { if (!(v >= 1)) return; onUse(); setBusy(v); setRes(null); try { setRes(await bet({ tokenId, outcome }, v)); } catch (e) { setRes({ ok: false, text: e instanceof Error ? e.message : "Erro." }); } finally { setBusy(null); } };
  const odd = ask && ask > 0 && ask < 1 ? (1 / ask).toFixed(2).replace(".", ",") : "—";
  return (
    <div className="border-t border-white/10 px-3 py-2">
      <p className="flex items-center gap-1.5 text-xs">
        <span className="rounded bg-[#ff1f3d] px-1.5 py-0.5 text-[10px] font-black text-black">BET</span>
        <b className="truncate">{outcome}</b>
        <span className="ml-auto font-mono text-sm font-black">{odd}</span>
        <span className="font-mono text-[10px] text-zinc-400">{ask ? Math.round(ask * 100) + "¢" : ""}</span>
      </p>
      {!server && !hasVault ? (
        <a href="/carteira" className="mt-1 block text-[11px] font-semibold text-sky-300 hover:underline">Guarde sua chave para apostar daqui →</a>
      ) : (
        <div className="mt-1.5 grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)] gap-1">
          {amounts.map((v) => (
            <button key={v} type="button" disabled={busy !== null || !ask} onClick={() => void go(v)}
              className="min-h-8 rounded-md bg-white/10 text-xs font-black hover:bg-[#ff1f3d] hover:text-black disabled:opacity-50">
              {busy === v ? "…" : `$${v}`}
            </button>
          ))}
          {/* Any amount (owner 2026-11-24: "quando aparecer um alerta eu digito quanto eu quero"). */}
          <form className="flex min-w-0 overflow-hidden rounded-md border border-white/20" onSubmit={(e) => { e.preventDefault(); void go(Number(typed.replace(",", "."))); }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value.replace(/[^0-9.,]/g, ""))} inputMode="decimal" placeholder="US$" aria-label="Valor da aposta em US$"
              onFocus={onUse} className="w-full min-w-0 bg-transparent px-1.5 text-xs font-bold outline-none" />
            <button type="submit" disabled={busy !== null || !ask || !(Number(typed.replace(",", ".")) >= 1)} className="bg-[#ff1f3d] px-1.5 text-[10px] font-black text-black disabled:opacity-40">BET</button>
          </form>
        </div>
      )}
      {res && <p className={"mt-1 text-[11px] " + (res.ok ? "text-emerald-300" : "text-red-300")}>{res.text}{res.needUnlock && <> · <a href="/carteira" className="underline">abrir carteira</a></>}</p>}
    </div>
  );
}
