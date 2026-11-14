/**
 * The page's single Sports channel (R52): one socket for every listener, "pong" to the server's
 * "ping", watchdog and capped jittered reconnects, closed while the page is hidden, a volume budget
 * for the all-sports broadcast, and nothing left running after the last listener leaves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSportsChannel, sportsBackoffMs, SPORTS_LIMITS, SPORTS_WS_URL } from "./sports-live-socket";

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((e?: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e?: unknown) => void) | null = null;
  onclose: ((e?: unknown) => void) | null = null;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(x: string) { this.sent.push(x); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  frame(data: string) { this.onmessage?.({ data }); }
  drop() { this.readyState = 3; this.onclose?.(); }
}
function fakeDoc() {
  const ls = new Set<() => void>();
  return { visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, f: () => void) => ls.add(f), removeEventListener: (_: string, f: () => void) => ls.delete(f),
    set(v: DocumentVisibilityState) { this.visibilityState = v; ls.forEach((f) => f()); }, count: () => ls.size };
}
const setup = () => {
  const doc = fakeDoc();
  const ch = createSportsChannel({ now: () => Date.now(), rand: () => 0.5, doc: doc as never, makeSocket: (u) => new FakeSocket(u) as never });
  return { ch, doc };
};
const listener = (needle: string) => {
  const got: unknown[] = [];
  return { got, l: { filter: (raw: string) => raw.includes(needle), onMessage: (m: unknown) => { got.push(m); } } };
};

describe("Sports channel", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse("2026-11-14T13:00:00Z")); FakeSocket.all = []; });
  afterEach(() => vi.useRealTimers());

  it("one socket for every listener, no subscribe message, pong to ping, and nothing left after the last one leaves", () => {
    const { ch, doc } = setup();
    const a = listener("1762448"), b = listener("1762448");
    const statuses: string[] = [];
    const offA = ch.subscribe(a.l, (s) => statuses.push(s)), offB = ch.subscribe(b.l);
    expect(FakeSocket.all).toHaveLength(1);
    const ws = FakeSocket.all[0]!;
    expect(ws.url).toBe(SPORTS_WS_URL);
    ws.open();
    expect(ws.sent).toEqual([]);                 // broadcast channel: nothing is sent to subscribe
    ws.frame("ping");
    expect(ws.sent).toEqual(["pong"]);
    ws.frame(JSON.stringify({ gameId: 1762448, score: "7-5|1-0|Bo3" }));
    ws.frame(JSON.stringify({ gameId: 999, score: "2-1" }));
    ws.frame(JSON.stringify([{ gameId: 1762448, score: "8-5|1-0|Bo3" }, { gameId: 1, score: "0-0" }]));
    expect(a.got).toHaveLength(3);               // the batch is offered element by element (the panel filters)
    expect(b.got).toHaveLength(3);
    offA(); offB();
    expect(ws.closed).toBe(true);
    expect(statuses).toEqual(["idle", "connecting", "open"]);
    expect(ch.status()).toBe("idle");
    expect(doc.count()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("non-matching frames are never parsed; oversize frames are dropped", () => {
    const { ch } = setup();
    const parse = vi.spyOn(JSON, "parse");
    const a = listener("1762448");
    const off = ch.subscribe(a.l);
    FakeSocket.all[0]!.open();
    FakeSocket.all[0]!.frame(JSON.stringify({ gameId: 5, homeTeam: "Arsenal", score: "1-0" }));
    expect(parse).not.toHaveBeenCalled();
    FakeSocket.all[0]!.frame('{"gameId":1762448,"pad":"' + "x".repeat(SPORTS_LIMITS.maxFrameBytes) + '"}');
    expect(parse).not.toHaveBeenCalled();
    expect(a.got).toHaveLength(0);
    parse.mockRestore();
    off();
  });

  it("a silent socket is replaced; reconnects back off with jitter and stop after the failure cap", () => {
    const { ch } = setup();
    const off = ch.subscribe(listener("x").l);
    FakeSocket.all[0]!.open();
    vi.advanceTimersByTime(SPORTS_LIMITS.watchdogMs + 5_000);   // no frame at all, not even ping
    expect(FakeSocket.all[0]!.closed).toBe(true);
    expect(ch.status()).toBe("reconnecting");
    vi.advanceTimersByTime(sportsBackoffMs(1, 0.5));
    expect(FakeSocket.all).toHaveLength(2);
    for (let i = 0; i < SPORTS_LIMITS.maxFailures + 2; i++) {
      FakeSocket.all.at(-1)!.drop();
      vi.advanceTimersByTime(SPORTS_LIMITS.maxBackoffMs * 2);
    }
    expect(ch.status()).toBe("unavailable");
    const sockets = FakeSocket.all.length;
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeSocket.all.length).toBe(sockets);                // no endless retry
    off();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("backoff: exponential from 1 s, +-30 % jitter, capped at 60 s", () => {
    expect(sportsBackoffMs(1, 0)).toBe(700);
    expect(sportsBackoffMs(1, 0.999999)).toBe(1300);
    expect(sportsBackoffMs(3, 0.5)).toBe(4000);
    expect(sportsBackoffMs(20, 0.5)).toBe(60_000);
    expect(sportsBackoffMs(20, 0.999999)).toBeLessThanOrEqual(78_000);
  });

  it("a socket that never opens is retried after the connect timeout", () => {
    const { ch } = setup();
    const off = ch.subscribe(listener("x").l);
    vi.advanceTimersByTime(SPORTS_LIMITS.connectTimeoutMs + 1);
    expect(FakeSocket.all[0]!.closed).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(FakeSocket.all).toHaveLength(2);
    off();
  });

  it("hidden page: closed after the grace period, reopened when shown again", () => {
    const { ch, doc } = setup();
    const off = ch.subscribe(listener("x").l);
    FakeSocket.all[0]!.open();
    doc.set("hidden");
    vi.advanceTimersByTime(SPORTS_LIMITS.hiddenGraceMs - 1);
    expect(FakeSocket.all[0]!.closed).toBe(false);              // a quick tab switch keeps it
    vi.advanceTimersByTime(2);
    expect(FakeSocket.all[0]!.closed).toBe(true);
    expect(ch.status()).toBe("paused_hidden");
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeSocket.all).toHaveLength(1);                     // nothing while hidden
    doc.set("visible");
    expect(FakeSocket.all).toHaveLength(2);
    off();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the all-sports broadcast above the minute budget closes the socket for this page view", () => {
    const { ch } = setup();
    const off = ch.subscribe(listener("1762448").l);
    FakeSocket.all[0]!.open();
    const frame = JSON.stringify({ gameId: 7, score: "1-0", pad: "y".repeat(2000) });
    for (let i = 0; i < 200 && FakeSocket.all[0]!.readyState === 1; i++) FakeSocket.all[0]!.frame(frame);
    expect(ch.status()).toBe("paused_volume");
    expect(FakeSocket.all[0]!.closed).toBe(true);
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeSocket.all).toHaveLength(1);
    off();
    expect(vi.getTimerCount()).toBe(0);
  });
});
