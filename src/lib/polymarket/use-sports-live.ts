import { useEffect, useReducer, useRef, useState } from "react";
import { sportsChannel, type SportsSocketStatus } from "./sports-live-socket";
import {
  EMPTY_LIVE, mentionsGame, reduceLive, snapshotFromGammaEvent, snapshotFromSportsMessage,
  type EventTeams, type LiveIdentity, type LiveReject, type LiveSnapshot, type LiveState,
} from "./sports-live";

/** Official public Gamma API (documented, CORS *); read-only, one event. */
export const gammaEventUrl = (eventId: string) => "https://gamma-api.polymarket.com/events/" + encodeURIComponent(eventId);
/** The source caches each read up to ~5 min (cache-control max-age=300): reading faster adds nothing. */
export const SPORTS_POLL_MS = 45_000;
/** While the Sports channel delivers this game (it re-sends each live game about every 20 s), the channel
 * is the source of truth: the cached REST read only re-checks identity, every 3 min, and its snapshot is
 * not applied (mixing the browser's receive clock with the source's update clock could reorder them). */
export const SPORTS_POLL_WHILE_REALTIME_MS = 180_000;
export const SPORTS_REALTIME_WINDOW_MS = 60_000;
const MAX_POLL_BACKOFF_MS = 180_000;
const READ_TIMEOUT_MS = 10_000;

export type SportsLiveView = {
  state: LiveState;
  /** Event teams and order, verified against the linked market (null until the first good read). */
  teams: EventTeams | null;
  /** Linked event that has not published a score yet. */
  waiting: boolean;
  problem: LiveReject | null;
  rest: { readAt: number | null; failing: boolean };
  ws: { status: SportsSocketStatus; messageAt: number | null };
};
type Channel = ReturnType<typeof sportsChannel>;
export type SportsLiveDeps = { fetch: typeof fetch; channel: () => Channel; now: () => number };
const defaultDeps: SportsLiveDeps = { fetch: (...a) => fetch(...a), channel: sportsChannel, now: () => Date.now() };
/** Identity problems that no later read can fix for this page view (the link is wrong): stop reading. */
const PERMANENT: ReadonlySet<LiveReject> = new Set(["other_event", "game_mismatch", "teams_mismatch", "format_mismatch"]);

/**
 * In-memory live sports state of ONE linked series for the open match page (R52): nothing is
 * persisted (no React Query, so the 24 h persisted cache never brings an old "live" back), nothing
 * is written, and a failure here never touches odds, the page or the pick. Reads only while the page
 * is visible; stops when the source says the series ended.
 */
export function useSportsLive(identity: LiveIdentity | null, names: { t1: string; t2: string }, enabled: boolean,
  deps: SportsLiveDeps = defaultDeps): SportsLiveView {
  const namesRef = useRef(names);
  namesRef.current = names;
  const [state, dispatch] = useReducer((s: LiveState, a: LiveSnapshot | "reset") => (a === "reset" ? EMPTY_LIVE : reduceLive(s, a, namesRef.current)), EMPTY_LIVE);
  const [teams, setTeams] = useState<EventTeams | null>(null);
  /** Official game id read from the event itself, used by the Sports channel when the link carried none. */
  const [eventGameId, setEventGameId] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<LiveReject | null>(null);
  const [rest, setRest] = useState<{ readAt: number | null; failing: boolean }>({ readAt: null, failing: false });
  const [ws, setWs] = useState<{ status: SportsSocketStatus; messageAt: number | null }>({ status: "idle", messageAt: null });
  const key = identity ? [identity.eventId, identity.slug, identity.gameId, identity.team1Label, identity.team2Label, identity.format].join("|") : "";
  const idRef = useRef(identity);
  idRef.current = identity;
  const ended = state.snapshot?.ended === true;
  const wsAtRef = useRef<number | null>(null);
  const realtime = () => wsAtRef.current !== null && deps.now() - wsAtRef.current <= SPORTS_REALTIME_WINDOW_MS;

  // A different fixture or link starts from nothing (the panel is also keyed by fixture).
  useEffect(() => { dispatch("reset"); wsAtRef.current = null; setTeams(null); setEventGameId(null); setWaiting(false); setProblem(null); setRest({ readAt: null, failing: false }); }, [key]);

  useEffect(() => {
    const id = idRef.current;
    if (!enabled || !id || ended || typeof window === "undefined") return;
    let stopped = false, delay = SPORTS_POLL_MS, timer: ReturnType<typeof setTimeout> | null = null, inflight: AbortController | null = null;
    const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    const schedule = (ms: number) => { if (!stopped && !hidden()) timer = setTimeout(read, ms); };
    async function read() {
      timer = null;
      if (stopped || hidden()) return;
      const ctrl = new AbortController();
      inflight = ctrl;
      const timeout = setTimeout(() => ctrl.abort(), READ_TIMEOUT_MS);
      try {
        const res = await deps.fetch(gammaEventUrl(id!.eventId), { cache: "no-store", signal: ctrl.signal, headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error("http_" + res.status);
        const json: unknown = await res.json();
        if (stopped) return;
        const now = deps.now();
        const r = snapshotFromGammaEvent(json, id!, now);
        setRest({ readAt: now, failing: false });
        delay = SPORTS_POLL_MS;
        if (!r.ok) {
          setProblem(r.reason);
          if (PERMANENT.has(r.reason)) return; // the link does not hold: no more reads, nothing shown
        } else {
          setProblem(null);
          setTeams((t) => (t && t.orientation === r.value.teams.orientation && t.a.name === r.value.teams.a.name && t.b.name === r.value.teams.b.name ? t : r.value.teams));
          setWaiting(r.value.waiting);
          if (r.value.gameId && !id!.gameId) setEventGameId(r.value.gameId);
          if (r.value.snapshot && !realtime()) dispatch(r.value.snapshot);
          if (r.value.snapshot?.ended === true) return; // final state: stop reading
        }
      } catch {
        if (stopped) return;
        setRest((s) => ({ ...s, failing: true }));
        delay = Math.min(MAX_POLL_BACKOFF_MS, delay * 2);
      } finally {
        clearTimeout(timeout);
        if (inflight === ctrl) inflight = null;
      }
      schedule(delay === SPORTS_POLL_MS && realtime() ? SPORTS_POLL_WHILE_REALTIME_MS : delay);
    }
    const onVisibility = () => {
      if (hidden()) { if (timer) { clearTimeout(timer); timer = null; } }
      else if (!timer && !inflight) void read();
    };
    document.addEventListener("visibilitychange", onVisibility);
    void read();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      inflight?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // `deps` is fixed per mount; `key` captures the identity.
  }, [enabled, key, ended]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const base = idRef.current;
    const id = base && !base.gameId && eventGameId ? { ...base, gameId: eventGameId } : base;
    if (!enabled || !id || !teams || ended || typeof window === "undefined" || typeof WebSocket === "undefined") { setWs((w) => (w.status === "idle" ? w : { ...w, status: "idle" })); return; }
    const unsubscribe = deps.channel().subscribe({
      filter: (raw) => mentionsGame(raw, id),
      onMessage: (msg, at) => {
        const r = snapshotFromSportsMessage(msg, id, teams, at);
        if (r.ok) { wsAtRef.current = at; dispatch(r.value); setWs((w) => ({ ...w, messageAt: at })); }
      },
    }, (status) => setWs((w) => (w.status === status ? w : { ...w, status })));
    return unsubscribe;
  }, [enabled, key, teams, ended, eventGameId]); // eslint-disable-line react-hooks/exhaustive-deps

  return { state, teams, waiting, problem, rest, ws };
}
