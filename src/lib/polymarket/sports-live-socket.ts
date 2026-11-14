/**
 * One shared connection per page to Polymarket's public Sports channel
 * (wss://sports-api.polymarket.com/ws; docs: api-reference/wss/sports, asyncapi-sports.json).
 * The channel is a broadcast of every active sports event, with no subscription message (none is
 * sent). Its documented 5-s ping is a protocol ping the browser answers by itself: the 10-min capture of
 * 2026-11-14 saw no text "ping" (a text one would still get "pong"). Measured volume: about 58 messages
 * and 10 KB a minute in total, each live game re-sent about every 20 s.
 * - Only while at least one panel listens AND the page is visible (closed 15 s after it is hidden).
 * - Frames are pre-filtered by the listener's own ids before any JSON.parse; frames above 16 KB dropped.
 * - Watchdog: no message at all for 60 s (about 58 a minute were measured) = dead socket, reconnect. Reconnects back off with
 *   jitter up to 60 s and stop after 8 failures in a row (until the page is shown again).
 * - Volume budget: the broadcast carries every sport. Above 256 KB or 1 500 frames in a minute (about 25x
 *   the measured rate) the socket is closed for this page view ("paused_volume") and the panel keeps its
 *   periodic read.
 * Never a wallet, an order or the CLOB book: sports state only, display only (R52).
 */
export type SportsSocketStatus = "idle" | "connecting" | "open" | "reconnecting" | "paused_hidden" | "paused_volume" | "unavailable";
export type SportsListener = { filter: (raw: string) => boolean; onMessage: (msg: unknown, receivedAt: number) => void };
type StatusListener = (s: SportsSocketStatus) => void;

export const SPORTS_WS_URL = "wss://sports-api.polymarket.com/ws";
export const SPORTS_LIMITS = { maxFrameBytes: 16_384, budgetBytesPerMin: 262_144, budgetFramesPerMin: 1_500,
  watchdogMs: 60_000, connectTimeoutMs: 10_000, hiddenGraceMs: 15_000, maxBackoffMs: 60_000, maxFailures: 8 } as const;

/** Pure: next reconnect delay, exponential from 1 s with +-30 % jitter (`rand` in [0, 1)). */
export function sportsBackoffMs(failures: number, rand: number): number {
  const base = Math.min(SPORTS_LIMITS.maxBackoffMs, 1000 * 2 ** Math.max(0, failures - 1));
  return Math.round(base * (0.7 + 0.6 * Math.min(Math.max(rand, 0), 0.999999)));
}

type Env = { now: () => number; rand: () => number; doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> | null;
  makeSocket: (url: string) => WebSocket };
const defaultEnv = (): Env => ({ now: () => Date.now(), rand: () => Math.random(), doc: typeof document === "undefined" ? null : document,
  makeSocket: (url) => new WebSocket(url) });

/** The channel manager (one per page; exported for tests with an injected environment). */
export function createSportsChannel(env: Env = defaultEnv()) {
  const listeners = new Set<SportsListener>();
  const statusListeners = new Set<StatusListener>();
  let status: SportsSocketStatus = "idle";
  let ws: WebSocket | null = null;
  let failures = 0, lastFrameAt = 0, windowStart = 0, windowBytes = 0, windowFrames = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null, watchdog: ReturnType<typeof setInterval> | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null, connectTimer: ReturnType<typeof setTimeout> | null = null;
  let volumePaused = false;

  const setStatus = (s: SportsSocketStatus) => { if (s !== status) { status = s; statusListeners.forEach((l) => l(s)); } };
  const visible = () => !env.doc || env.doc.visibilityState !== "hidden";
  const clearTimers = () => {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (watchdog) { clearInterval(watchdog); watchdog = null; }
    if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
  };
  const drop = () => {
    const s = ws; ws = null;
    if (s) { s.onopen = s.onmessage = s.onerror = s.onclose = null; try { s.close(); } catch { /* already closed */ } }
  };
  const stop = (next: SportsSocketStatus) => { clearTimers(); drop(); setStatus(next); };
  const scheduleReconnect = () => {
    drop(); clearTimers();
    if (!listeners.size || volumePaused) return;
    if (!visible()) { setStatus("paused_hidden"); return; }
    failures++;
    if (failures > SPORTS_LIMITS.maxFailures) { setStatus("unavailable"); return; }
    setStatus("reconnecting");
    reconnectTimer = setTimeout(() => { reconnectTimer = null; open(); }, sportsBackoffMs(failures, env.rand()));
  };
  const onFrame = (data: unknown) => {
    const now = env.now();
    lastFrameAt = now;
    if (typeof data !== "string") return;
    if (now - windowStart >= 60_000) { windowStart = now; windowBytes = 0; windowFrames = 0; }
    windowBytes += data.length; windowFrames++;
    if (windowBytes > SPORTS_LIMITS.budgetBytesPerMin || windowFrames > SPORTS_LIMITS.budgetFramesPerMin) {
      volumePaused = true; stop("paused_volume"); return;
    }
    if (data === "ping") { try { ws?.send("pong"); } catch { /* the watchdog reconnects */ } return; }
    if (data.length > SPORTS_LIMITS.maxFrameBytes) return;
    const wanted = [...listeners].filter((l) => l.filter(data));
    if (!wanted.length) return;
    let msg: unknown;
    try { msg = JSON.parse(data); } catch { return; }
    // A frame may batch several updates in an array: each element is offered to the listeners.
    for (const one of Array.isArray(msg) ? msg.slice(0, 200) : [msg]) for (const l of wanted) l.onMessage(one, now);
  };
  function open() {
    if (ws || !listeners.size || volumePaused) return;
    if (!visible()) { setStatus("paused_hidden"); return; }
    setStatus(failures ? "reconnecting" : "connecting");
    let s: WebSocket;
    try { s = env.makeSocket(SPORTS_WS_URL); } catch { scheduleReconnect(); return; }
    ws = s;
    connectTimer = setTimeout(() => { connectTimer = null; if (ws === s && s.readyState !== 1) scheduleReconnect(); }, SPORTS_LIMITS.connectTimeoutMs);
    s.onopen = () => {
      if (ws !== s) return;
      if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
      lastFrameAt = env.now(); windowStart = lastFrameAt; windowBytes = 0; windowFrames = 0;
      setStatus("open");
      watchdog = setInterval(() => { if (ws === s && env.now() - lastFrameAt > SPORTS_LIMITS.watchdogMs) scheduleReconnect(); }, 5_000);
    };
    s.onmessage = (e) => { if (ws === s) { failures = 0; onFrame(e.data); } };
    s.onerror = () => { if (ws === s) scheduleReconnect(); };
    s.onclose = () => { if (ws === s) scheduleReconnect(); };
  }
  const onVisibility = () => {
    if (visible()) {
      if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = null; }
      if (!ws && listeners.size && !volumePaused) { failures = 0; clearTimers(); open(); }
    } else if (ws && !hiddenTimer) {
      hiddenTimer = setTimeout(() => { hiddenTimer = null; if (!visible()) stop("paused_hidden"); }, SPORTS_LIMITS.hiddenGraceMs);
    }
  };

  return {
    subscribe(l: SportsListener, onStatus?: StatusListener): () => void {
      listeners.add(l);
      if (onStatus) { statusListeners.add(onStatus); onStatus(status); }
      if (listeners.size === 1) env.doc?.addEventListener("visibilitychange", onVisibility);
      open();
      return () => {
        listeners.delete(l);
        if (onStatus) statusListeners.delete(onStatus);
        if (!listeners.size) {
          env.doc?.removeEventListener("visibilitychange", onVisibility);
          if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = null; }
          failures = 0; volumePaused = false;
          stop("idle");
        }
      };
    },
    status: () => status,
  };
}

let shared: ReturnType<typeof createSportsChannel> | null = null;
/** The page's single channel (created on first use, in the browser only). */
export function sportsChannel() {
  if (!shared) shared = createSportsChannel();
  return shared;
}
