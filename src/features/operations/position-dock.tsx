/* eslint-disable @typescript-eslint/no-explicit-any -- browser Picture-in-Picture APIs and SDK payloads */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { friendlyOrderReason } from "@/lib/engine/order-reason";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, GripHorizontal, PictureInPicture2, X } from "lucide-react";
import { getBetRoute, getRealOrder, placeOrder } from "@/lib/trading.functions";
import { finishMyRealOrder, getMyWallet, reserveMyRealOrder } from "@/lib/my-wallet.functions";
import { parseOpenPositions, sellLimit, type OpenPosition } from "@/lib/engine/open-positions";
import { parseCs2Period, parseCs2Score } from "@/lib/polymarket/sports-live";
import { createSportsChannel, sportsChannel } from "@/lib/polymarket/sports-live-socket";
import { officialGameId } from "@/lib/polymarket/market-data";
import { applyMarketFrame, parseMarketFrames } from "@/lib/polymarket/ws-market";
import type { CLOBBook } from "@/lib/polymarket/market-data";
import { statusFromResponse } from "@/lib/engine/trading-guards";

const QuickBetTicket = lazy(() => import("./quick-bet-ticket").then((m) => ({ default: m.QuickBetTicket })));

const usd = (v: number) => "US$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (p: number) => Math.round(p * 100) + "¢";
const odd = (p: number) => (p > 0 && p < 1 ? (1 / p).toFixed(2).replace(".", ",") : "—");
/** Pure: a position is still open while its outcome trades strictly between 1¢ and 99¢. */
export const stillOpen = (p: { curPrice: number }) => p.curPrice > 0.01 && p.curPrice < 0.99;
const HIDE_KEY = "7x-position-dock-hidden-v1";
const POS_KEY = "7x-position-dock-v1";

/** The viewer's own public Polymarket address: the real-account holder's from Stockholm, everyone else's vault. */
function useMyAddress(): string | null {
  const readRoute = useServerFn(getBetRoute);
  const readWallet = useServerFn(getMyWallet);
  const route = useQuery({ queryKey: ["bet-route"], queryFn: () => readRoute(), staleTime: 30_000, meta: { persist: false } });
  const holder = route.data?.holder === true;
  const wallet = useQuery({ queryKey: ["my-wallet"], queryFn: () => readWallet(), staleTime: 60_000, enabled: route.isSuccess && !holder, meta: { persist: false } });
  if (holder) return (route.data as { funder?: string | null }).funder ?? null;
  const a = (wallet.data?.vault as { funder_address?: string } | null | undefined)?.funder_address;
  return a && /^0x[0-9a-fA-F]{40}$/.test(a) ? a.toLowerCase() : null;
}

/** Open CS2 positions, re-read every 5 s while the site or the pinned window is on screen. */
function usePositions(address: string | null, pinned: boolean) {
  return useQuery({
    queryKey: ["my-open-positions", address],
    enabled: !!address,
    queryFn: async () => {
      const r = await fetch(`https://data-api.polymarket.com/v2/positions?user=${address}&limit=100`, { cache: "no-store" });
      if (!r.ok) throw new Error("positions");
      return parseOpenPositions(await r.json());
    },
    refetchInterval: () => (pinned || document.visibilityState === "visible" ? 5_000 : false),
    staleTime: 4_000,
    meta: { persist: false },
  });
}

/** While the box is pinned the site tab is usually hidden, and the page's shared Sports channel pauses when hidden:
 * the pinned box keeps its own channel that ignores visibility (one extra socket, only while pinned). */
let pinnedSports: ReturnType<typeof createSportsChannel> | null = null;
const pinnedChannel = () => (pinnedSports ??= createSportsChannel({ now: () => Date.now(), rand: () => Math.random(), doc: null, makeSocket: (u) => new WebSocket(u) }));
/** Last time the live Sports channel updated each event's score (the Gamma read is older than that). */
const wsAt = new Map<string, number>();
type Score = { gameId: string | null; a: string; b: string; maps: { a: number; b: number }; rounds: { a: number; b: number } | null; map: number | null; bestOf: number; live: boolean; ended: boolean };

/** Official Polymarket sports state of the position's event (series in maps, current map, rounds when published).
 * The Gamma read is cached up to ~5 min by the source, so the live Sports channel (seconds) updates it in between. */
function useScore(slug: string, pinned: boolean) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["position-score", slug],
    enabled: /^[\w-]{3,200}$/.test(slug),
    queryFn: async (): Promise<Score | null> => {
      // The live channel is fresher than the cached Gamma read: keep its score while it is talking.
      const cur = client.getQueryData<Score | null>(["position-score", slug]);
      if (cur && Date.now() - (wsAt.get(slug) ?? 0) < 60_000) return cur;
      const r = await fetch(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
      if (!r.ok) return null;
      const e = (await r.json())?.[0];
      const s = parseCs2Score(e?.score);
      if (!e || !s) return null;
      const teams: any[] = Array.isArray(e.teams) ? e.teams : [];
      return { gameId: officialGameId(e.gameId) ?? null, a: String(teams[0]?.name ?? "Time A"), b: String(teams[1]?.name ?? "Time B"), maps: s.maps, rounds: s.rounds,
        map: parseCs2Period(e.period, s.bestOf), bestOf: s.bestOf, live: e.live === true, ended: e.ended === true };
    },
    refetchInterval: () => (pinned || document.visibilityState === "visible" ? 10_000 : false),
    staleTime: 8_000,
    meta: { persist: false },
  });
  // The Sports channel (seconds) names the game by its official id only; home = the event's teams[0] = side "a".
  const gameId = q.data?.gameId ?? null;
  useEffect(() => {
    if (!gameId || typeof window === "undefined") return;
    return (pinned ? pinnedChannel() : sportsChannel()).subscribe({
      filter: (raw) => raw.includes(gameId),
      onMessage: (msg) => {
        const m = msg as Record<string, unknown> | null;
        if (!m || officialGameId(m.gameId) !== gameId) return;
        const sc = parseCs2Score(m.score);
        if (!sc) return;
        wsAt.set(slug, Date.now());
        client.setQueryData<Score | null>(["position-score", slug], (old) => old ? {
          ...old, maps: sc.maps, rounds: sc.rounds, bestOf: sc.bestOf,
          map: parseCs2Period(m.period, sc.bestOf) ?? old.map,
          live: typeof m.live === "boolean" ? m.live : old.live, ended: typeof m.ended === "boolean" ? m.ended : old.ended,
        } : old);
      },
    });
  }, [gameId, slug, client, pinned]);
  return q;
}

/**
 * Live best bid of the open positions' tokens from the public CLOB market channel (the positions API is minutes
 * behind): the price you would sell at now. Read-only; one socket for the box, only while positions exist.
 */
function useLiveBids(tokens: string[]): Map<string, number> {
  const [bids, setBids] = useState<Map<string, number>>(new Map());
  const key = [...tokens].sort().join(",");
  useEffect(() => {
    if (!key || typeof window === "undefined" || typeof WebSocket === "undefined") return;
    const allow = new Set(key.split(","));
    const books = new Map<string, CLOBBook>();
    let ws: WebSocket | null = null, ping: ReturnType<typeof setInterval> | null = null, retry: ReturnType<typeof setTimeout> | null = null, stopped = false;
    const best = (b: CLOBBook | undefined) => { const xs = (b?.bids ?? []).map((l) => Number(l.price)).filter((p) => p > 0 && p < 1); return xs.length ? Math.max(...xs) : null; };
    const open = () => {
      if (stopped) return;
      const sock = new WebSocket("wss://ws-subscriptions-clob.polymarket.com/ws/market");
      ws = sock;
      sock.onopen = () => {
        sock.send(JSON.stringify({ type: "market", assets_ids: [...allow], custom_feature_enabled: true }));
        ping = setInterval(() => { if (sock.readyState === WebSocket.OPEN) sock.send("PING"); }, 10_000);
      };
      sock.onmessage = (ev: MessageEvent) => {
        if (typeof ev.data !== "string" || ev.data === "PONG") return;
        const changed = parseMarketFrames(ev.data).flatMap((fr) => applyMarketFrame(books, fr, allow, Date.now()));
        if (!changed.length) return;
        setBids((prev) => { const next = new Map(prev); for (const t of changed) { const b = best(books.get(t)); if (b !== null) next.set(t, b); } return next; });
      };
      sock.onclose = () => { if (ping) clearInterval(ping); ping = null; if (!stopped) retry = setTimeout(open, 3000); };
      sock.onerror = () => { try { sock.close(); } catch { /* closed */ } };
    };
    open();
    return () => { stopped = true; if (retry) clearTimeout(retry); if (ping) clearInterval(ping); try { ws?.close(); } catch { /* closed */ } };
  }, [key]);
  return bids;
}

/** The position re-priced at the live best bid (value, result), when the channel has it. */
function withLivePrice(p: OpenPosition, bid: number | undefined): OpenPosition {
  if (bid === undefined || !(bid > 0)) return p;
  const valueUsd = p.size * bid, cost = p.size * p.avgPrice;
  return { ...p, curPrice: bid, valueUsd, pnlUsd: valueUsd - cost, pnlPct: cost > 0 ? (valueUsd - cost) / cost : p.pnlPct };
}

/** Sell the whole position now (best bid less 2¢): holder through Stockholm, everyone else from their own vault. */
function useSell(p: OpenPosition) {
  const readRoute = useServerFn(getBetRoute);
  const place = useServerFn(placeOrder);
  const readOrder = useServerFn(getRealOrder);
  const reserve = useServerFn(reserveMyRealOrder);
  const finish = useServerFn(finishMyRealOrder);
  const [state, setState] = useState<{ busy: boolean; msg: string | null; ok: boolean }>({ busy: false, msg: null, ok: false });
  const sell = useCallback(async () => {
    setState({ busy: true, msg: "Vendendo…", ok: true });
    try {
      const bt = await import("@/lib/browser-trading");
      const limit = sellLimit(await bt.bestBid(p.tokenId));
      if (limit === null) { setState({ busy: false, msg: "Ninguém comprando agora.", ok: false }); return; }
      const route = await readRoute();
      if (route.holder && route.executor === "vps") {
        const r: any = await place({ data: { tokenId: p.tokenId, conditionId: p.conditionId || null, outcome: p.outcome, side: "SELL", amountUsd: Math.max(1, Math.floor(p.size * limit * 100) / 100), limitPrice: limit, idempotencyKey: `sell:${p.tokenId.slice(-12)}:${Date.now()}` } });
        const o = r?.order;
        if (!o || o.status === "discarded") { setState({ busy: false, msg: o?.reason ?? "Não enviada.", ok: false }); return; }
        const t0 = Date.now();
        for (;;) {
          await new Promise((res) => setTimeout(res, 200));
          const cur: any = await readOrder({ data: { id: o.id } });
          if (cur && !["eligible", "submitted"].includes(cur.status)) {
            const ok = cur.status === "filled" || cur.status === "partially_filled";
            setState({ busy: false, msg: ok ? `Vendida${cur.avg_price ? ` a ${cents(Number(cur.avg_price))}` : ""}` : (cur.reason ? friendlyOrderReason(String(cur.reason)).text : String(cur.status)).slice(0, 140), ok });
            return;
          }
          if (Date.now() - t0 > 20_000) { setState({ busy: false, msg: "Sem resposta do servidor.", ok: false }); return; }
        }
      }
      if (!bt.currentSession()) { setState({ busy: false, msg: "Desbloqueie a carteira (Comprar mais) e tente de novo.", ok: false }); return; }
      const geo = await bt.myGeoblock();
      const res0 = await reserve({ data: { idempotencyKey: `sell:${p.tokenId}:${Date.now()}`, source: "manual", sourceRef: null, tokenId: p.tokenId, conditionId: p.conditionId || null, outcome: p.outcome, side: "SELL", limitPrice: limit, amountCents: Math.max(1, Math.round(p.size * limit * 100)), geoblock: geo } as never });
      if (!res0.ok) { setState({ busy: false, msg: res0.reason ?? "Não registrada.", ok: false }); return; }
      if (geo.blocked !== false) {
        await finish({ data: { id: res0.id, status: "discarded", reason: "País não liberado pela Polymarket." } });
        setState({ busy: false, msg: "A Polymarket não libera ordens de onde você está.", ok: false });
        return;
      }
      let res: any;
      try { res = await bt.sellFak(p.tokenId, p.size, limit); } catch (e) { res = { error: e instanceof Error ? e.message : String(e) }; }
      const status = statusFromResponse(res);
      await finish({ data: { id: res0.id, status, reason: res?.errorMsg || res?.error || null, clobOrderId: res?.orderID ?? null, response: res ? { status: res.status ?? null, orderID: res.orderID ?? null } : null } });
      const ok = status === "filled" || status === "partially_filled";
      setState({ busy: false, msg: ok ? "Vendida" : String(res?.errorMsg || res?.error || "Nada vendido").slice(0, 100), ok });
    } catch (e) { setState({ busy: false, msg: e instanceof Error ? e.message : "Erro.", ok: false }); }
  }, [p, readRoute, place, readOrder, reserve, finish]);
  return { ...state, sell };
}

function PositionCard({ p, pinned }: { p: OpenPosition; pinned: boolean }) {
  const score = useScore(p.eventSlug, pinned).data ?? null;
  const [buy, setBuy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const s = useSell(p);
  const up = p.pnlUsd >= 0;
  return (
    <article className="rounded-xl border border-border/70 bg-background/80 p-2.5">
      {score ? (
        <div className="mb-2 rounded-lg bg-black/40 px-2 py-1.5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <span className="truncate text-right text-xs font-bold">{score.a}</span>
            <span className="font-mono text-xl font-black tabular-nums">{score.maps.a}<span className="px-1 text-muted-foreground">:</span>{score.maps.b}</span>
            <span className="truncate text-xs font-bold">{score.b}</span>
          </div>
          <p className="mt-0.5 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
            {score.live && <span className="size-1.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />}
            {score.ended ? "Encerrado" : score.map ? `Mapa ${score.map} de ${score.bestOf}` : `MD${score.bestOf}`}
            {score.rounds && !score.ended && <b className="font-mono text-foreground">{score.rounds.a}–{score.rounds.b} rounds</b>}
          </p>
        </div>
      ) : <p className="mb-1.5 truncate text-[11px] text-muted-foreground" title={p.title}>{p.title}</p>}
      <p className="truncate text-[11px] text-muted-foreground" title={p.title}>{score ? p.title : null}</p>
      <div className="flex items-baseline justify-between gap-2">
        <b className="truncate text-sm">{p.outcome}</b>
        <span className="font-mono text-lg font-black">{odd(p.curPrice)}</span>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-1 text-[10px] text-muted-foreground">
        <span>{p.size.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} cotas<br /><b className="text-foreground">{cents(p.avgPrice)} → {cents(p.curPrice)}</b></span>
        <span>vale<br /><b className="text-foreground">{usd(p.valueUsd)}</b></span>
        <span>resultado<br /><b className={up ? "text-emerald-300" : "text-red-300"}>{up ? "+" : ""}{usd(p.pnlUsd)}{p.pnlPct !== null ? ` (${up ? "+" : ""}${Math.round(p.pnlPct * 100)}%)` : ""}</b></span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button type="button" onClick={() => setBuy((v) => !v)} className="min-h-8 rounded-md bg-emerald-500/20 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30">
          {buy ? "Fechar" : "Comprar mais"}
        </button>
        <button type="button" disabled={s.busy} onClick={() => (confirm ? (setConfirm(false), void s.sell()) : setConfirm(true))}
          className="min-h-8 rounded-md bg-red-500/20 text-xs font-bold text-red-200 hover:bg-red-500/30 disabled:opacity-50">
          {s.busy ? "Vendendo…" : confirm ? "Confirmar venda" : "Vender tudo"}
        </button>
      </div>
      {s.msg && <p className={"mt-1 text-[11px] " + (s.ok ? "text-emerald-300" : "text-red-300")}>{s.msg}</p>}
      {buy && (
        <div className="mt-2 overflow-hidden rounded-lg border border-border/60">
          <Suspense fallback={<p className="p-2 text-xs text-muted-foreground">Abrindo…</p>}>
            <QuickBetTicket target={{ tokenId: p.tokenId, outcome: p.outcome, market: p.title, conditionId: p.conditionId || null, price: p.curPrice || null }} onDone={() => setBuy(false)} />
          </Suspense>
        </div>
      )}
    </article>
  );
}

function DockBody({ positions, pinned, onPin, onClose, dragHandle, pinnedVideo = false }: { positions: OpenPosition[]; pinned: boolean; onPin?: (() => void) | undefined; onClose?: (() => void) | undefined; dragHandle?: ((e: ReactPointerEvent) => void) | undefined; pinnedVideo?: boolean }) {
  const [min, setMin] = useState(false);
  const total = positions.reduce((t, p) => t + p.valueUsd, 0);
  return (
    <div className="flex max-h-full flex-col overflow-hidden rounded-2xl border border-[#ff1f3d]/40 bg-card text-foreground shadow-2xl shadow-black/60">
      <header onPointerDown={dragHandle} className={"flex items-center gap-2 border-b border-border/60 px-2.5 py-2 " + (dragHandle ? "cursor-grab touch-none select-none active:cursor-grabbing" : "")}>
        {dragHandle && <GripHorizontal className="size-4 text-muted-foreground" aria-hidden="true" />}
        <span className="size-2 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
        <b className="text-xs">Minhas posições ({positions.length})</b>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">{usd(total)}</span>
        {onPin && <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onPin} title={pinnedVideo ? "Tirar da tela" : "Fixar na tela (fica por cima de tudo, até fora do navegador)"} aria-label={pinnedVideo ? "Tirar da tela" : "Fixar na tela"} aria-pressed={pinnedVideo}
          className={"inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-bold hover:bg-muted " + (pinnedVideo ? "text-emerald-300" : "text-muted-foreground")}><PictureInPicture2 className="size-4" />{pinnedVideo ? "Fixado" : "Fixar"}</button>}
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setMin((v) => !v)} aria-label={min ? "Abrir" : "Minimizar"} className="rounded p-1 hover:bg-muted">{min ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</button>
        {onClose && <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onClose} aria-label="Esconder" className="rounded p-1 hover:bg-muted"><X className="size-4" /></button>}
      </header>
      {!min && <div className="space-y-2 overflow-y-auto p-2">{positions.map((p) => <PositionCard key={p.tokenId} p={p} pinned={pinned} />)}</div>}
    </div>
  );
}

/** Opens an always-on-top window (Document Picture-in-Picture, Chrome/Edge/Opera) and renders into it. */
function usePip(onClosed: () => void) {
  const [win, setWin] = useState<Window | null>(null);
  const supported = typeof window !== "undefined" && "documentPictureInPicture" in window;
  const open = useCallback(async () => {
    const api = (window as any).documentPictureInPicture;
    if (!api) return;
    const w: Window = await api.requestWindow({ width: 340, height: 460 });
    // Same look in the pinned window: copy the site's styles and theme.
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
        const style = w.document.createElement("style");
        style.textContent = css;
        w.document.head.appendChild(style);
      } catch {
        if (sheet.href) { const link = w.document.createElement("link"); link.rel = "stylesheet"; link.href = sheet.href; w.document.head.appendChild(link); }
      }
    }
    w.document.documentElement.className = document.documentElement.className;
    w.document.body.className = "bg-background p-1.5 text-foreground";
    w.document.title = "7x · posições";
    w.addEventListener("pagehide", () => { setWin(null); onClosed(); });
    setWin(w);
  }, [onClosed]);
  const close = useCallback(() => { win?.close(); setWin(null); }, [win]);
  return { win, open, close, supported };
}

/**
 * Fallback pin for browsers without Document Picture-in-Picture (Firefox, Safari, Opera…): the positions are drawn
 * on a canvas, streamed into a muted video and shown in the browser's video Picture-in-Picture, which stays on top
 * of every window. Read-only (score, odd, value, result, refreshed every second); buying and selling stay on the site.
 */
function useVideoPip(draw: (ctx: CanvasRenderingContext2D, w: number) => number, onClosed: () => void) {
  const supported = typeof document !== "undefined" && (document as any).pictureInPictureEnabled === true
    && typeof HTMLCanvasElement !== "undefined" && typeof (HTMLCanvasElement.prototype as any).captureStream === "function";
  const ref = useRef<{ canvas: HTMLCanvasElement; video: HTMLVideoElement; timer: number } | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const [on, setOn] = useState(false);
  const stop = useCallback(() => {
    const r = ref.current;
    if (!r) return;
    window.clearInterval(r.timer);
    if ((document as any).pictureInPictureElement === r.video) void (document as any).exitPictureInPicture().catch(() => undefined);
    r.video.remove();
    ref.current = null;
    setOn(false);
  }, []);
  const open = useCallback(async () => {
    if (ref.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1260;
    const paint = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const h = drawRef.current(ctx, canvas.width);
      if (canvas.height !== h) { canvas.height = h; drawRef.current(ctx, canvas.width); }
    };
    canvas.height = 600;
    paint();
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none";
    video.srcObject = (canvas as any).captureStream(4);
    document.body.appendChild(video);
    const timer = window.setInterval(paint, 1000);
    ref.current = { canvas, video, timer };
    video.addEventListener("leavepictureinpicture", () => { stop(); onClosed(); });
    try {
      await video.play();
      await (video as any).requestPictureInPicture();
      setOn(true);
    } catch { stop(); onClosed(); }
  }, [stop, onClosed]);
  useEffect(() => () => stop(), [stop]);
  return { supported, on, open, close: stop };
}

/** Canvas picture of the positions for the video pin (same data as the cards, read from the query cache). */
function paintPositions(ctx: CanvasRenderingContext2D, w: number, positions: OpenPosition[], client: QueryClient): number {
  // Drawn at 3x a 420 px design (sharp when the browser enlarges the pinned window); the top 34 px stay clear
  // for the controls the browser draws over a pinned video.
  const S = w / 420, list = positions.slice(0, 3);
  const TOP = 34, HEAD = 34, CARD = 150, GAP = 8;
  const H = Math.round((TOP + HEAD + list.length * (CARD + GAP) + 6) * S);
  if (ctx.canvas.height !== H) return H;
  ctx.setTransform(S, 0, 0, S, 0, 0);
  const W = 420;
  const font = (px: number, weight = 600, mono = false) => `${weight} ${px}px ${mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "Inter, system-ui, -apple-system, Segoe UI, sans-serif"}`;
  const text = (t: string, x: number, y: number, o: { px: number; w?: number; mono?: boolean; color?: string; align?: CanvasTextAlign; max?: number }) => {
    ctx.font = font(o.px, o.w ?? 600, o.mono); ctx.fillStyle = o.color ?? "#f4f4f5"; ctx.textAlign = o.align ?? "left";
    let s = t;
    if (o.max) while (s.length > 1 && ctx.measureText(s).width > o.max) s = s.slice(0, -2) + "…";
    ctx.fillText(s, x, y);
  };
  const box = (x: number, y: number, bw: number, bh: number, r: number, fill: string, stroke?: string) => {
    ctx.beginPath();
    if (typeof (ctx as any).roundRect === "function") (ctx as any).roundRect(x, y, bw, bh, r); else ctx.rect(x, y, bw, bh);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  };
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#09090b"; ctx.fillRect(0, 0, W, H / S);
  // Header (below the browser's controls).
  const hy = TOP + HEAD / 2;
  ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(18, hy, 4, 0, Math.PI * 2); ctx.fill();
  text(`Minhas posições (${positions.length})`, 30, hy, { px: 14, w: 700 });
  text(usd(positions.reduce((t, p) => t + p.valueUsd, 0)), W - 14, hy, { px: 13, mono: true, color: "#a1a1aa", align: "right" });
  list.forEach((p, i) => {
    const y = TOP + HEAD + i * (CARD + GAP);
    box(10, y, W - 20, CARD, 12, "#131318", "#27272a");
    const sc = client.getQueryData<Score | null>(["position-score", p.eventSlug]) ?? null;
    // Score strip.
    box(18, y + 8, W - 36, 50, 9, "#000000");
    if (sc) {
      ctx.font = font(22, 800, true);
      const gap = ctx.measureText(`${sc.maps.a} : ${sc.maps.b}`).width / 2 + 12;
      text(sc.a, W / 2 - gap, y + 25, { px: 13, w: 700, color: "#fb923c", align: "right", max: 140 });
      text(`${sc.maps.a} : ${sc.maps.b}`, W / 2, y + 25, { px: 22, w: 800, mono: true, align: "center" });
      text(sc.b, W / 2 + gap, y + 25, { px: 13, w: 700, color: "#60a5fa", max: 140 });
      const sub = sc.ended ? "Encerrado" : `${sc.map ? `Mapa ${sc.map} de ${sc.bestOf}` : `MD${sc.bestOf}`}${sc.rounds && !sc.ended ? ` · ${sc.rounds.a}–${sc.rounds.b} rounds` : ""}`;
      ctx.font = font(11, 500);
      const half = ctx.measureText(sub).width / 2;
      if (sc.live && !sc.ended) { ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(W / 2 - half - 2, y + 46, 3, 0, Math.PI * 2); ctx.fill(); }
      text(sub, W / 2 + 5, y + 46, { px: 11, w: 500, color: "#a1a1aa", align: "center" });
    } else text(p.title, W / 2, y + 33, { px: 12, w: 500, color: "#a1a1aa", align: "center", max: W - 60 });
    // Side and odd.
    text(p.title.replace(/^Counter-Strike:\s*/i, ""), 22, y + 72, { px: 10, w: 500, color: "#71717a", max: W - 44 });
    text(p.outcome, 22, y + 92, { px: 16, w: 800, max: W - 120 });
    text(odd(p.curPrice), W - 22, y + 92, { px: 20, w: 800, mono: true, align: "right" });
    // Figures.
    const up = p.pnlUsd >= 0, cols = [22, 150, 290];
    const lab = ["cotas", "vale", "resultado"];
    lab.forEach((l, k) => text(l, cols[k]!, y + 114, { px: 10, w: 500, color: "#71717a" }));
    text(`${p.size.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} · ${cents(p.avgPrice)} → ${cents(p.curPrice)}`, cols[0]!, y + 131, { px: 12, w: 700, mono: true, max: 125 });
    text(usd(p.valueUsd), cols[1]!, y + 131, { px: 12, w: 700, mono: true });
    text(`${up ? "+" : ""}${usd(p.pnlUsd)}${p.pnlPct !== null ? ` (${up ? "+" : ""}${Math.round(p.pnlPct * 100)}%)` : ""}`, cols[2]!, y + 131, { px: 12, w: 800, color: up ? "#34d399" : "#f87171", max: W - cols[2]! - 18 });
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = "left";
  return H;
}

/**
 * Floating box of the viewer's open CS2 positions (owner 2026-11-24): drag it anywhere on the site, minimise it, or
 * pin it on the screen in an always-on-top window to keep it visible while using other tabs and apps. Score from the
 * official Polymarket sports state; buy more with the same ticket as the odds; sell all at the best bid.
 */
export function PositionDock() {
  const address = useMyAddress();
  const [pinned, setPinned] = useState(false);
  // Closing survives page changes and reloads (owner 2026-11-25: "não sai mesmo eu clicando em fechar"): the hidden set
  // of positions is kept in this browser until a new position appears.
  const [hidden, setHiddenState] = useState<string | null>(() => { try { return localStorage.getItem(HIDE_KEY); } catch { return null; } });
  const setHidden = (v: string | null) => { setHiddenState(v); try { if (v === null) localStorage.removeItem(HIDE_KEY); else localStorage.setItem(HIDE_KEY, v); } catch { /* no storage */ } };
  const q = usePositions(address, pinned);
  const live = useLiveBids((q.data ?? []).map((p) => p.tokenId));
  // A market already decided (price at 1¢ or less, or 99¢ or more) is not an open bet anymore: it leaves the box.
  const positions = (q.data ?? []).map((p) => withLivePrice(p, live.get(p.tokenId))).filter(stillOpen);
  const pip = usePip(useCallback(() => setPinned(false), []));
  const client = useQueryClient();
  const vpip = useVideoPip((ctx, w) => paintPositions(ctx, w, positions, client), useCallback(() => setPinned(false), []));
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const pinNow = () => {
    setPinMsg(null);
    if (pip.supported) { setPinned(true); void pip.open(); return; }
    if (vpip.supported) { setPinned(true); void vpip.open(); return; }
    setPinMsg("Este navegador não deixa fixar por cima de tudo. No Chrome ou no Edge funciona.");
  };
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try { const v = JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return v; } catch { /* default */ }
    return { x: 16, y: 96 };
  });
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const onDrag = (e: ReactPointerEvent) => {
    drag.current = { dx: e.clientX - (window.innerWidth - pos.x), dy: e.clientY - pos.y };
    const move = (ev: PointerEvent) => {
      if (!drag.current) return;
      const x = Math.min(window.innerWidth - 120, Math.max(8, window.innerWidth - (ev.clientX - drag.current.dx)));
      const y = Math.min(window.innerHeight - 60, Math.max(8, ev.clientY - drag.current.dy));
      setPos({ x, y });
    };
    const up = () => {
      drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setPos((p) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* no storage */ } return p; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // Re-show when a new position appears after the box was hidden.
  const signature = positions.map((p) => p.tokenId).join(",");
  useEffect(() => { if (hidden !== null && signature && hidden !== signature) setHidden(null); }, [hidden, signature]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!positions.length) { if (pip.win) pip.close(); if (vpip.on) vpip.close(); return null; }
  const body = (inPip: boolean): ReactNode => (
    <DockBody positions={positions} pinned={pinned}
      onPin={inPip ? undefined : vpip.on ? () => { vpip.close(); setPinned(false); } : pinNow}
      pinnedVideo={!inPip && vpip.on}
      onClose={inPip ? () => pip.close() : () => setHidden(signature)}
      dragHandle={inPip ? undefined : onDrag} />
  );
  return (
    <>
      {pip.win && createPortal(body(true), pip.win.document.body)}
      {!pip.win && hidden !== signature && (
        <div className="fixed z-[60] w-[min(340px,calc(100vw-16px))]" style={{ right: pos.x, top: pos.y, maxHeight: "calc(100vh - 110px)" }} aria-label="Minhas posições abertas">
          {body(false)}
          {pinMsg && <p role="status" className="mt-1 rounded-lg border border-amber-500/40 bg-card px-2 py-1 text-[11px] text-amber-200">{pinMsg}</p>}
        </div>
      )}
    </>
  );
}
